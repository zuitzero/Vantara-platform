import { PrismaClient, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
const {configuration,prepare}=require('../../scripts/pilot02-prepare.cjs');
const {inspectDatabase}=require('../../scripts/pilot01-check.cjs');
const integration=process.env.PILOT02_PREPARE_INTEGRATION==='1'?describe:describe.skip;
integration('Commercial fixture real isolated PostgreSQL',()=>{
  let admin:PrismaClient,runtime:PrismaClient,c:any;
  const check=(v:unknown)=>{if(!v)throw new Error('SYNTHETIC_PREPARATION_REGRESSION');};
  const snapshot=async()=>{const rows=[];for(const m of Prisma.dmmf.datamodel.models)rows.push((await (admin as any)[m.name[0].toLowerCase()+m.name.slice(1)].findMany()).map((r:unknown)=>JSON.stringify(r)).sort());return createHash('sha256').update(JSON.stringify(rows)).digest('hex');};
  beforeAll(async()=>{c=configuration(process.env);admin=new PrismaClient({datasources:{db:{url:c.admin}}});runtime=new PrismaClient({datasources:{db:{url:c.runtime}}});// configuration/prepare attest identity and validate every existing synthetic row before writes.
},15000);
  afterAll(async()=>{await admin?.$disconnect();await runtime?.$disconnect();});
  it('creates valid accounts, trial and eligible housekeeping without weakening the original diagnostic',async()=>{
    const now=new Date(Date.now()-36*3600000);const result=await prepare(admin,runtime,c,now);check([0,2].includes(result.appendedStays));check(await admin.operationalStaff.count()===2);check(await admin.subscription.count()===2);
    const diagnostic=await inspectDatabase(runtime,{port:Number(c.expected.port),address:'127.0.0.1',password:c.password});check(diagnostic.every((r:string)=>r==='READY_PASSWORD_MATCH'));
  },20000);
  it('appends renewed stays without deleting history and subsequent calls are idempotent',async()=>{
    const old=await admin.reservation.findMany({select:{id:true}});const result=await prepare(admin,runtime,c);check(result.appendedStays===2);check(await admin.reservation.count()===old.length+2);for(const row of old)check(await admin.reservation.findUnique({where:{id:row.id}}));
    const before=await snapshot();check((await prepare(admin,runtime,c)).appendedStays===0);check(before===await snapshot());
  },20000);
  it('refuses effective identity mismatch and foreign data without modifying any row',async()=>{
    const before=await snapshot();let refused=false;try{await prepare(admin,runtime,{...c,expected:{...c.expected,systemIdentifier:'0000000000000000000'}});}catch{refused=true;}check(refused && before===await snapshot());
    const guest=await admin.guest.findFirstOrThrow();await admin.guest.update({where:{id:guest.id},data:{phone:'SYNTHETIC corruption sentinel'}});
    const corrupt=await snapshot();refused=false;try{await prepare(admin,runtime,c);}catch{refused=true;}check(refused && corrupt===await snapshot());await admin.guest.update({where:{id:guest.id},data:{phone:null}});
    const profile=await admin.operationalStaff.findFirstOrThrow();await admin.operationalStaff.update({where:{id:profile.id},data:{operationalStatus:'INACTIVE'}});
    const inactive=await snapshot();refused=false;try{await prepare(admin,runtime,c);}catch{refused=true;}check(refused && inactive===await snapshot());await admin.operationalStaff.update({where:{id:profile.id},data:{operationalStatus:'ACTIVE'}});
  },20000);
});
