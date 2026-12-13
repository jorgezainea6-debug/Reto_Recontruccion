import { run, runWrite, SetupError } from "../scripts/db";
import { seedDemo } from "./demo";

run(async () => {
  if (process.env.DEMO_MODE !== "true") throw new SetupError("El seed requiere DEMO_MODE=true.");
  let inserted = false;
  await runWrite(async client => {
    inserted = await seedDemo(client);
  });
  console.log(inserted ? "Demo creada." : "Demo ya existente. Se conservaron sus operaciones.");
});
