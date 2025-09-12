import { GoogleGenerativeAI } from "@google/generative-ai";
import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse } from "./types";

export class GeminiProvider implements ILLMProvider {
  readonly name = "gemini";
  private client: GoogleGenerativeAI;
  private defaultConfig: LLMConfig;

  constructor(apiKey?: string) {
    // Initialize Google Generative AI client with correct SDK
    this.client = new GoogleGenerativeAI(
      apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ""
    );

    // Set default configuration with stable models
    this.defaultConfig = {
      model: "gemini-1.5-pro", // Stable model for chat
      temperature: 0.7,
      maxTokens: 2000,
    };
  }

  async generateChatResponse(
    messages: ChatMessage[],
    config?: Partial<LLMConfig>
  ): Promise<LLMResponse> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      // Get the generative model
      const model = this.client.getGenerativeModel({ 
        model: finalConfig.model,
        generationConfig: {
          temperature: finalConfig.temperature,
          maxOutputTokens: finalConfig.maxTokens,
        },
      });

      // Convert messages to Gemini format
      const { contents, systemInstruction } = this.convertMessagesToGeminiFormat(messages);
      
      // Configure chat with system instruction if present
      const chat = systemInstruction 
        ? model.startChat({ 
            history: contents.slice(0, -1), // All messages except the last one
            systemInstruction: systemInstruction
          })
        : model.startChat({ 
            history: contents.slice(0, -1)
          });

      // Send the last message
      const lastMessage = contents[contents.length - 1];
      const result = await chat.sendMessage(lastMessage.parts[0].text);
      
      const response = result.response;
      const content = response.text() || 
        "I apologize, but I couldn't generate a response at this time.";

      return {
        content,
        usage: response.usageMetadata ? {
          promptTokens: response.usageMetadata.promptTokenCount,
          completionTokens: response.usageMetadata.candidatesTokenCount,
          totalTokens: response.usageMetadata.totalTokenCount,
        } : undefined
      };
    } catch (error) {
      console.error("Gemini API Error:", error);
      throw new Error("Failed to generate AI response. Please check your Gemini API key and try again.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    // Use faster model for quick tasks like title generation
    const titleConfig = { 
      ...this.defaultConfig, 
      model: "gemini-1.5-flash", // Faster model for titles
      temperature: 0.3,
      maxTokens: 20,
      ...config 
    };

    try {
      const model = this.client.getGenerativeModel({ 
        model: titleConfig.model,
        generationConfig: {
          temperature: titleConfig.temperature,
          maxOutputTokens: titleConfig.maxTokens,
        },
      });

      const prompt = `Generate a short, descriptive title (max 6 words) for a conversation that starts with the following message. Respond only with the title, no quotes or additional text.\n\n${firstMessage}`;
      
      const result = await model.generateContent(prompt);
      const response = result.response;
      
      return response.text()?.trim() || "New Conversation";
    } catch (error) {
      console.error("Error generating title:", error);
      return "New Conversation";
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Optimized: Just check if API key is available instead of making expensive calls
      const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
      return Boolean(apiKey?.trim());
    } catch (error) {
      console.warn("Gemini provider unavailable:", error);
      return false;
    }
  }

  getDefaultConfig(): LLMConfig {
    return { ...this.defaultConfig };
  }

  /**
   * Update the API key for this provider
   */
  updateApiKey(apiKey: string): void {
    this.client = new GoogleGenerativeAI(apiKey);
  }

  /**
   * Update the default configuration for this provider
   */
  updateDefaultConfig(config: Partial<LLMConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
  }

  /**
   * Convert standard ChatMessage format to Gemini's native format
   * Structure: { role: "user"|"model", parts: [{ text }] }
   */
  private convertMessagesToGeminiFormat(messages: ChatMessage[]): {
    contents: Array<{ role: "user" | "model"; parts: [{ text: string }] }>;
    systemInstruction?: string;
  } {
    if (messages.length === 0) {
      return { contents: [] };
    }

    let systemInstruction = "";
    const contents: Array<{ role: "user" | "model"; parts: [{ text: string }] }> = [];

    // Extract system messages first
    for (const message of messages) {
      if (message.role === "system") {
        systemInstruction += (systemInstruction ? "\n\n" : "") + message.content;
      }
    }

    // Convert conversation messages to Gemini format
    for (const message of messages) {
      if (message.role === "user") {
        contents.push({
          role: "user",
          parts: [{ text: message.content }]
        });
      } else if (message.role === "assistant") {
        contents.push({
          role: "model", // Gemini uses "model" instead of "assistant"
          parts: [{ text: message.content }]
        });
      }
    }

    return {
      contents,
      systemInstruction: systemInstruction || undefined
    };
  }
}