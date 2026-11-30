// Preloaded in every process under test. No host name can be resolved, so
// nothing leaves this machine, and each attempt is written to NETLOG: a test
// fails when a call even tries to reach anything but its local mock instances.
const dns = require("dns");
const fs = require("fs");

dns.lookup = (host, options, callback) => {
  const done = typeof options === "function" ? options : callback;
  fs.appendFileSync(process.env.NETLOG, `${host}\n`);
  process.nextTick(() =>
    done(Object.assign(new Error(`blocked by the test: ${host}`), { code: "ENOTFOUND" }))
  );
};
require("module").syncBuiltinESMExports();
