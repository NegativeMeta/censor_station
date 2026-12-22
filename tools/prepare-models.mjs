import { localModel, models } from "./server/models.mjs";

for (const name of models.keys()) {
  console.log("Checking", name);
  console.log(await localModel(name, process.argv.includes("--offline")));
}
