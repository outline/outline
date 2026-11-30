if (process.env.NODE_ENV !== "test") {
  require("@dotenvx/dotenvx").config({
    quiet: true,
    ignore: ["MISSING_ENV_FILE"],
  });
}

require("../storage/database");
require("../storage/redis");

export {};
