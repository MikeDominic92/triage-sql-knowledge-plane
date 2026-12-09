declare module "sql.js/dist/sql-wasm-browser.js" {
  import initSqlJs from "sql.js";
  export type Database = initSqlJs.Database;
  export type SqlValue = initSqlJs.SqlValue;
  export default initSqlJs;
}
