import { Injectable } from '@angular/core';
import { GoogleGenAI, Type } from '@google/genai';

@Injectable({
  providedIn: 'root'
})
export class GeminiService {
  private ai: GoogleGenAI;

  constructor() {
    this.ai = new GoogleGenAI({ apiKey: process.env['API_KEY'] || '' });
  }

  async generateMissionProfile(): Promise<{ name: string; objective: string }> {
    try {
      const model = 'gemini-2.5-flash';
      const prompt = 'Generate a cool, short sci-fi mission name (max 4 words) and a one-sentence dramatic objective (max 15 words) for a spaceship pilot dodging asteroid fields in a neon void.';
      
      const response = await this.ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              objective: { type: Type.STRING }
            },
            required: ['name', 'objective']
          }
        }
      });

      const text = response.text;
      if (text) {
        return JSON.parse(text);
      }
      return { name: 'Operation: Void Dash', objective: 'Survive the asteroid belt at all costs.' };
    } catch (e) {
      console.error('Gemini API Error:', e);
      return { name: 'Offline Protocol', objective: 'Communications down. Survive on your own.' };
    }
  }
}