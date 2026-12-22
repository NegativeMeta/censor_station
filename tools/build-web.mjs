import { build } from "vite";
process.env.VITE_APP_MODE = "web";
await build();
