import "dotenv/config";

export function testDatabaseUrl() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith("_test")) {
    throw new Error(
      "TEST_DATABASE_URL must reference a dedicated database ending in _test",
    );
  }
  return url;
}

export function barrier(parties: number) {
  let arrived = 0;
  let release: () => void;
  let timeout: NodeJS.Timeout;
  const ready = new Promise<void>((resolve, reject) => {
    release = resolve;
    timeout = setTimeout(
      () => reject(new Error("Barrier participants did not arrive")),
      3500,
    );
  });
  return () => {
    if (++arrived === parties) {
      clearTimeout(timeout);
      release();
    }
    return ready;
  };
}
