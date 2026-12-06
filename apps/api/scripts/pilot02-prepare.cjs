// Explicit operator-only preparation for a NEW isolated release-candidate environment.
// Never invoked by API startup, migration, or an automatic job. No schema/role/grant changes.
const { PrismaClient } = require('@prisma/client');
const fs = require('node:fs');
const path = require('node:path');
const { configuration: pilotConfiguration, ids, MARKER, matches, passwordHash, appendScenario } = require('./pilot01.cjs');
const { DATABASE_MARKER, connectionSafety, emptyDatabase, syntheticGraph } = require('./pilot01-safety.cjs');
const refuse = () => { throw new Error('PILOT_RC_TARGET_OR_DATA_REJECTED'); };
function configuration(env) {
  const runtime = new URL(pilotConfiguration(env).url);
  let admin; try { admin = new URL(env.PILOT_RC_ADMIN_URL); } catch { refuse(); }
  if (env.VANTARA_ENV !== 'local' || runtime.hostname !== '127.0.0.1' || !runtime.password || !runtime.port || runtime.port === '5432' || Number(runtime.port) < 1024) refuse();
  if (admin.protocol !== 'postgresql:' || admin.hostname !== runtime.hostname || admin.port !== runtime.port || admin.pathname !== runtime.pathname || admin.username !== 'vantara_rc_provisioner' || !admin.password || admin.hash || [...admin.searchParams].some(([k,v])=>k !== 'schema' || v !== 'public')) refuse();
  const file = env.PILOT_RC_IDENTITY_FILE;
  if (!file || !path.isAbsolute(file)) refuse();
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o600) refuse();
  const expected = JSON.parse(fs.readFileSync(file,'utf8'));
  if (expected.purpose !== 'FC04_SYNTHETIC_RC' || expected.database !== 'vantara_pilot01' || expected.port !== runtime.port || !/^\d{19,20}$/.test(expected.systemIdentifier ?? '') || !path.isAbsolute(expected.dataDirectory ?? '') || fs.realpathSync(expected.dataDirectory) !== expected.dataDirectory || /vantara-pilot0(?:1r?|2)-postgres\/?$/.test(expected.dataDirectory)) refuse();
  return {runtime:runtime.toString(),admin:admin.toString(),expected,password:env.PILOT01_PASSWORD};
}
async function attest(db, expected) {
  const rows = await db.$queryRaw`SELECT current_database() AS database, current_user AS role,
    current_setting('data_directory') AS directory, inet_server_port()::text AS port,
    host(inet_server_addr()) AS address, pg_is_in_recovery() AS replica,
    current_setting('server_version_num')::int AS version,
    (SELECT system_identifier::text FROM pg_control_system()) AS identifier,
    shobj_description(d.oid,'pg_database') AS marker FROM pg_database d WHERE datname=current_database()`;
  const r=rows[0];
  if (rows.length!==1 || r.database!==expected.database || r.role!=='vantara_rc_provisioner' || r.directory!==expected.dataDirectory || r.port!==expected.port || r.address!=='127.0.0.1' || r.replica || r.identifier!==expected.systemIdentifier || r.marker!==DATABASE_MARKER || r.version<180000 || r.version>=190000) refuse();
}
async function prepare(admin,runtime,config,now=new Date()) {
  await attest(admin,config.expected);
  await runtime.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;await connectionSafety(tx);});
  return admin.$transaction(async tx=>{
    await attest(tx,config.expected);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(350135)`;
    const tenants=await tx.tenant.findMany();const users=await tx.user.findMany();const members=await tx.membership.findMany();
    if (!tenants.length && !users.length) {
      await emptyDatabase(tx);
      for(const side of ['a','b']){const f=ids(side);await tx.tenant.create({data:{id:f.tenant,slug:f.tenant,name:f.name,type:'HOTEL',memberships:{create:{role:'HOTEL_ADMIN',user:{create:{id:f.user,email:f.email,name:`DEMO Administrator ${side.toUpperCase()}`,passwordHash:passwordHash(config.password)}}}}}});}
    } else {
      if(tenants.length!==2 || users.length!==2 || members.length!==2 || !['a','b'].every(side=>{const f=ids(side),t=tenants.find(t=>t.id===f.tenant),u=users.find(u=>u.id===f.user),m=members.find(m=>m.userId===f.user);return t?.name===f.name && t.slug===f.tenant && t.type==='HOTEL' && u?.email===f.email && u.name===`DEMO Administrator ${side.toUpperCase()}` && matches(config.password,u.passwordHash) && m?.tenantId===f.tenant && m.role==='HOTEL_ADMIN';})) refuse();
      const n=await tx.operationalStaff.count(),subs=await tx.subscription.count();
      if(!((n===0 && subs===0)||(n===2 && subs===2))) refuse();
      await syntheticGraph(tx,MARKER,{commercial:n===2});
    }
    const stays=await tx.reservation.findMany({where:{notes:MARKER,status:'CONFIRMED',checkOut:{gt:new Date(now.getTime()+86400000)}}});
    const renew=!['a','b'].every(side=>stays.some(s=>s.tenantId===ids(side).tenant));
    if(renew){
      await tx.guestConnectAccess.updateMany({where:{tenantId:{in:['pilot01-demo-a','pilot01-demo-b']},reservation:{notes:MARKER}},data:{revokedAt:now,generation:{increment:1}}});
      await appendScenario(tx,now,true);
    }
    for(const side of ['a','b']){
      const tenantId=ids(side).tenant;
      const subscription=await tx.subscription.findUnique({where:{tenantId}});
      if(!subscription) await tx.subscription.create({data:{id:`pilot02-rc-trial-${side}`,tenantId,plan:'LOBBY',status:'TRIALING',trialStartedAt:now,trialEndsAt:new Date(now.getTime()+14*86400000)}});
      else if(subscription.trialEndsAt.getTime()<now.getTime()+2*86400000) await tx.subscription.update({where:{tenantId},data:{trialStartedAt:now,trialEndsAt:new Date(now.getTime()+14*86400000)}});
      const membership=await tx.membership.findFirst({where:{tenantId,userId:ids(side).user,role:'HOTEL_ADMIN'}});
      if(!membership) refuse();
      await tx.operationalStaff.upsert({where:{membershipId:membership.id},update:{},create:{id:`pilot02-rc-housekeeping-${side}`,tenantId,membershipId:membership.id,department:'HOUSEKEEPING',operationalStatus:'ACTIVE'}});
    }
    await syntheticGraph(tx,MARKER,{commercial:true});
    return {ready:true,appendedStays:renew?2:0};
  },{isolationLevel:'Serializable',timeout:30000});
}
async function main(){let a,r;try{const c=configuration(process.env);a=new PrismaClient({datasources:{db:{url:c.admin}}});r=new PrismaClient({datasources:{db:{url:c.runtime}}});await prepare(a,r,c);console.log('PILOT_RC_SYNTHETIC_READY');}catch{console.error('PILOT_RC_PREPARATION_REFUSED_OR_FAILED');process.exitCode=1;}finally{try{await Promise.all([a,r].filter(Boolean).map(db=>db.$disconnect()));}catch{process.exitCode=1;}}}
if(require.main===module)void main();
module.exports={configuration,attest,prepare};
