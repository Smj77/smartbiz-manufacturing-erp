const {execFileSync}=require("node:child_process");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");

// Use libpq environment variables and a service account password file.
// Keep credentials out of command arguments and scheduler history.
function backup(directory,env=process.env){
  if(!directory||!path.isAbsolute(directory)||!fs.statSync(directory).isDirectory())
    throw Error("Provide an existing absolute backup directory.");
  if(!env.PGDATABASE||!env.PGHOST||!env.PGUSER)throw Error("Set PGHOST, PGDATABASE and PGUSER.");
  const stamp=new Date().toISOString().replace(/[:.]/g,"-");
  const file=path.join(directory,"smartbiz-"+stamp+"-"+randomUUID()+".dump");
  const temp=file+".partial";
  const opts={env,stdio:["ignore","ignore","inherit"],windowsHide:true};
  const handle=fs.openSync(temp,"wx",0o600);
  try{
    execFileSync("pg_dump",["--no-password","--format=custom"],{...opts,stdio:["ignore",handle,"inherit"]});
    fs.fsyncSync(handle);
  }finally{fs.closeSync(handle)}
  execFileSync("pg_restore",["--list",temp],opts);
  fs.renameSync(temp,file);
  return file;
}
module.exports=backup;
if(require.main===module)console.log(backup(process.argv[2]));
