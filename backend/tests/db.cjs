require("dotenv").config();
const { execFileSync } = require("node:child_process");
const url = new URL(process.env.DATABASE_URL);
const test = "smartbiz_docs_test_" + process.pid;
function run(program, args = [], input, db = test) {
  return execFileSync(program, args, {
    input,
    encoding: "utf8",maxBuffer:32*1024*1024,
    stdio: ["pipe", "pipe", "inherit"],
    env: {
      ...process.env,
      PGOPTIONS: "-c client_min_messages=warning",
      PGHOST: url.hostname,
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGPORT: url.port || "5432",
      PGDATABASE: db,
    },
  });
}
const sql = (query, db) => run("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-q"], query, db);
const migrate = (db) =>
  sql(
    require("fs")
      .readFileSync("../database/add_document_management.sql", "utf8")
      .replace(/^\uFEFF/, ""),
    db,
  );
if (process.argv[2] === "apply") migrate(url.pathname.slice(1));
else {
  const source = url.pathname.slice(1);
  const schema = run("pg_dump", ["--schema-only", "--no-owner", "--no-acl"], undefined, source);
  run("createdb", [test], undefined, source);
  try {
    sql(schema);
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.employees')"]).toString().trim())
      sql(require("fs").readFileSync("prisma/migrations/0004_workforce/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.procurement_actions')"]).toString().trim())
      sql(require("fs").readFileSync("prisma/migrations/0005_procurement/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.inventory_operations')"]).toString().trim())
      sql(require("fs").readFileSync("prisma/migrations/0006_inventory/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.operating_events')"]).toString().trim())
      sql(require("fs").readFileSync("prisma/migrations/0007_operations/migration.sql","utf8").replace(/^\uFEFF/,""));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.sales_dispatch_remaining')"]).trim())
      sql(require("fs").readFileSync("prisma/migrations/0008_partial_fulfillment/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.quality_holds')"]).trim())
      sql(require("fs").readFileSync("prisma/migrations/0009_quality/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.inventory_serial_first_receipt')"]).trim())
      sql(require("fs").readFileSync("prisma/migrations/0010_serial_returns/migration.sql","utf8"));
    if(!run("psql",["-XAt","-c","SELECT to_regclass('public.branch_location')"]).trim())
      sql(require("fs").readFileSync("prisma/migrations/0011_business_controls/migration.sql","utf8"));
    // A schema-only clone has no sequence kinds when Procurement is already deployed.
    sql("INSERT INTO document_types(code,title) VALUES ('PR','Purchase requisition'),('RFQ','Request for quotation'),('GRN','Goods receipt'),('PRT','Purchase return') ON CONFLICT DO NOTHING");
    migrate();
    migrate();
    console.log("Schema migration and repeat application passed");
    if (process.argv[2] === "test") {
      url.pathname = "/" + test;
      execFileSync(process.execPath, ["--import", "tsx", "tests/documents.ts"], {
        stdio: "inherit",
        env: { ...process.env, DATABASE_URL: url.href },
      });
      // Round-trip only the disposable fixture database, never the configured database.
      const restored = test + "_restored";
      const fs = require("node:fs");
      const directory=fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"smartbiz-fixture-"));
      const backup=require("../scripts/backup.cjs")(directory,{
        ...process.env, PGHOST:url.hostname,PGPORT:url.port||"5432",PGDATABASE:test,
        PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password)
      });
      run("createdb", [restored], undefined, source);
      try {
        run("pg_restore",["--exit-on-error","--no-owner","--no-acl","-d",restored,backup],undefined,restored);
        const fingerprint = "SELECT count(*),md5(string_agg(row_to_json(e)::text,',' ORDER BY id)) FROM operating_events e";
        const expected=run("psql",["-XAt","-c",fingerprint]);
        if(!Number(expected.split("|")[0])||expected!==run("psql",["-XAt","-c",fingerprint],undefined,restored))
          throw Error("Restored operations differ from original fixtures");
        console.log("Fixture backup and restore verification passed");
      } finally {
        run("dropdb", ["--force",restored], undefined, source);
        fs.unlinkSync(backup);
        fs.rmdirSync(directory);
      }
    }
  } catch (e) {
    if (e.status) process.exitCode = e.status;
    else throw e;
  } finally {
    run("dropdb", ["--force", test], undefined, source);
  }
}
