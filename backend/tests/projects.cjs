require("dotenv").config();
const { execFileSync } = require("node:child_process");
const url = new URL(process.env.DATABASE_URL);
const test = "smartbiz_projects_test_" + process.pid;
function run(program, args = [], input, db = test) {
  return execFileSync(program, args, {
    input,
    encoding: "utf8",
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

const source = url.pathname.slice(1);
run("createdb", [test], undefined, source);
try {
  url.pathname = "/" + test;
  const env = { ...process.env, DATABASE_URL: url.href };
  const prisma = (...args) =>
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", ...args], {
      env,
      stdio: "inherit",
    });
  if (process.argv[2] === "restore") {
    run("pg_restore", ["--exit-on-error", "--no-owner", "--no-acl", "-d", test, process.argv[3]]);
    if (!sql("SELECT to_regclass('public._prisma_migrations')").includes("_prisma_migrations"))
      prisma("resolve", "--applied", "0000_smartbiz");
  } else {
    run("psql", ["-Xq", "-v", "ON_ERROR_STOP=1", "-f", "prisma/migrations/0000_smartbiz/migration.sql"]);
    sql(
      "INSERT INTO document_types(code,title) VALUES ('PO','Purchase Order'),('SO','Sales Order'); INSERT INTO companies(name) VALUES ('Fixture A'),('Fixture B'); INSERT INTO roles(company_id,name,is_system) SELECT id,'Company Admin',true FROM companies;",
    );
    prisma("resolve", "--applied", "0000_smartbiz");
  }
  prisma("deploy");
  prisma("status");
  if (process.argv[2] !== "restore")
    execFileSync(process.execPath, ["--import", "tsx", "tests/projects.ts"], { env, stdio: "inherit" });
} catch (e) {
  if (!e.status) throw e;
  process.exitCode = e.status;
} finally {
  run("dropdb", ["--force", test], undefined, source);
}
