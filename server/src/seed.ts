import "dotenv/config";
import mongoose from "mongoose";
import { seedAll } from "./seed-data";
(async () => {
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/firoza-super-shop");
  console.log("Seeded:", await seedAll());
  await mongoose.disconnect();
})();
