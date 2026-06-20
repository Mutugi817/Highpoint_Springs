import 'dotenv/config';
import GeminiService from "./config/ai.js";
import DatabaseService from "./config/db.js";
import { WhatsAppBot } from "./config/whatsapp.js";

async function startApplication() {
    console.log("🚀 Booting up Juja Springs AI Bot (v3.0)...");
    
    const db = new DatabaseService();
    await db.initialize();

    const ai = new GeminiService(process.env.GEMINI_API_KEY);

    const bot = new WhatsAppBot(db, ai);
    await bot.connect();
}

startApplication();