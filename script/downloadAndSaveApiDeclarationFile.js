// Pulls the OpenRCT2 scripting API declaration file (openrct2.d.ts) from the develop branch into lib/.
// Pinned to develop on purpose: typechecking against tomorrow's API is a canary for upcoming breaks.
// Run once before `npm run typecheck` (lib/openrct2.d.ts is gitignored).

import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import { get as _get } from "https";

const request = {
    get: (url) =>
        new Promise((resolve, reject) => {
            const req = _get(url, (res) => {
                if (res.statusCode !== 200) {
                    reject(
                        new Error(`GET ${url} returned HTTP ${res.statusCode}`),
                    );
                    res.resume();
                    return;
                }

                let result = "";

                res.on("error", reject);

                res.on("data", (chunk) => {
                    result += chunk;
                });

                res.on("end", () => {
                    resolve(result);
                });
            });

            req.on("error", reject);
            req.end();
        }),
};

(async () => {
    const apiDeclarationFileData = await request.get(
        "https://raw.githubusercontent.com/OpenRCT2/OpenRCT2/develop/distribution/scripting/openrct2.d.ts",
    );

    await mkdir(join(process.cwd(), "lib"), { recursive: true });
    await writeFile(
        join(process.cwd(), "lib", "openrct2.d.ts"),
        apiDeclarationFileData,
    );
})();
