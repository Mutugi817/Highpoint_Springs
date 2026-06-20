import { GoogleGenerativeAI } from "@google/generative-ai";
import getBusinessKnowledge from "./knowledgebase.js";

class GeminiService {
    constructor(apiKey) {
        if (!apiKey) throw new Error("Gemini API Key is missing in .env");
        this.genAI = new GoogleGenerativeAI(apiKey);
    }

    sanitizeHistory(rawHistory) {
        if (!rawHistory || rawHistory.length === 0) return [];

        let sanitized = [];
        
        for (let i = 0; i < rawHistory.length; i++) {
            const msg = rawHistory[i];
            const text = msg.parts[0].text || " ";
            const role = (msg.role === 'model') ? 'model' : 'user'; // Ensure strict roles

            if (sanitized.length === 0) {
                // Must start with user
                if (role === 'user') {
                    sanitized.push({ role: 'user', parts: [{ text }] });
                }
            } else {
                const lastIdx = sanitized.length - 1;
                if (sanitized[lastIdx].role === role) {
                    sanitized[lastIdx].parts[0].text += `\n${text}`;
                } else {
                    sanitized.push({ role: role, parts: [{ text }] });
                }
            }
        }

        // Must end with model so the next appended message is user
        if (sanitized.length > 0 && sanitized[sanitized.length - 1].role === 'user') {
            sanitized.pop();
        }

        return sanitized;
    }

    async generateReply(userMessage, rawHistory) {
        try {
            // Re-instantiate model here to inject the exact CURRENT TIME into the system instructions
            const dynamicModel = this.genAI.getGenerativeModel({
                model: "gemini-3.5-flash", // <-- Fixes the 404 API Error
                systemInstruction: getBusinessKnowledge()
            });

            const cleanHistory = this.sanitizeHistory(rawHistory);

            const chat = dynamicModel.startChat({
                history: cleanHistory,
                generationConfig: {
                    temperature: 0.2, 
                    maxOutputTokens: 2000
                }
            });

            const result = await chat.sendMessage(userMessage);
            return result.response.text();
            
        } catch (error) {
            console.error("❌ [AI] API Error:", error);
            return "I'm having a little trouble connecting to my servers right now. Please try again in a minute.";
        }
    }
}

export default GeminiService