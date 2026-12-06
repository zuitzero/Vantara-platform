import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestsService } from './requests.service';
import { NotificationsService } from '../notifications/notifications.service';
import { auditActor } from '../rbac/audit-context';

function fixture() {
  let state:any = {id:'request-a',tenantId:'hotel-a',guestId:'guest-a',status:'CREATED'};
  const audits:any[]=[]; const notices:any[]=[];
  const tx:any={ guestRequest:{findFirst:jest.fn(async({where}:any)=>where.tenantId===state.tenantId?{...state}:null),update:jest.fn(async({data}:any)=>{state={...state,...Object.fromEntries(Object.entries(data).filter(([,v])=>v!==undefined))};return {...state};})}, auditLog:{create:jest.fn(async({data}:any)=>{audits.push(data);return data;})} };
  const notifications:any={queue:jest.fn(async(_:any,event:any)=>notices.push(event)),transaction:jest.fn(async(callback:any)=>{const before={...state};const n=audits.length;const m=notices.length;try{return await callback(tx);}catch(e){state=before;audits.splice(n);notices.splice(m);throw e;}})};
  return {tx,audits,notices,notifications,service:new RequestsService({} as any,notifications,{} as any),state:()=>state};
}
describe('Guest request transactional activity',()=>{
  it('records actor, tenant, entity and each successful transition once; retry is a no-op',async()=>{
    const f=fixture();await auditActor.run({tenantId:'hotel-a',userId:'admin-a'},async()=>{
      for(const status of ['ACKNOWLEDGED','IN_PROGRESS','COMPLETED'] as const){await f.service.updateForTenant('hotel-a','request-a',{status});await f.service.updateForTenant('hotel-a','request-a',{status});}
    });
    expect(f.audits).toHaveLength(3);expect(f.notices).toHaveLength(3);
    expect(f.audits.map(x=>x.metadata)).toEqual([{previousStatus:'CREATED',status:'ACKNOWLEDGED'},{previousStatus:'ACKNOWLEDGED',status:'IN_PROGRESS'},{previousStatus:'IN_PROGRESS',status:'COMPLETED'}]);
    for(const row of f.audits)expect(row).toMatchObject({tenantId:'hotel-a',actorUserId:'admin-a',actorType:'USER',action:'UPDATE',resourceType:'guest_request',resourceId:'request-a',success:true});
    expect(f.state().completedAt).toBeInstanceOf(Date);
  });
  it('does not record a denied tenant lookup or reopen',async()=>{
    const f=fixture();await expect(f.service.updateForTenant('hotel-b','request-a',{status:'ACKNOWLEDGED'})).rejects.toThrow(NotFoundException);expect(f.audits).toHaveLength(0);
    await f.service.updateForTenant('hotel-a','request-a',{status:'COMPLETED'});
    await expect(f.service.updateForTenant('hotel-a','request-a',{status:'IN_PROGRESS'})).rejects.toThrow(BadRequestException);expect(f.audits).toHaveLength(1);
  });
  it('rolls back status and audit if notification persistence fails',async()=>{
    const f=fixture();f.notifications.queue.mockRejectedValue(new Error('synthetic failure'));
    await expect(f.service.updateForTenant('hotel-a','request-a',{status:'ACKNOWLEDGED'})).rejects.toThrow('synthetic failure');expect(f.state().status).toBe('CREATED');expect(f.audits).toHaveLength(0);
  });
  it('does not record success on a stale CAS update',async()=>{
    const f=fixture();f.tx.guestRequest.update.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('synthetic',{code:'P2025',clientVersion:'test'}));
    await expect(f.service.updateForTenant('hotel-a','request-a',{status:'ACKNOWLEDGED'})).rejects.toThrow('changed');expect(f.audits).toHaveLength(0);
  });
  it('rolls back status if authenticated actor belongs to another tenant',async()=>{
    const f=fixture();await expect(auditActor.run({tenantId:'hotel-b',userId:'admin-b'},()=>f.service.updateForTenant('hotel-a','request-a',{status:'ACKNOWLEDGED'}))).rejects.toThrow('tenant');expect(f.state().status).toBe('CREATED');expect(f.audits).toHaveLength(0);
  });
});
