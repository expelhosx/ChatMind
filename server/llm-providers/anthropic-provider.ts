import Anthropic from "@anthropic-ai/sdk";
import type { ILLMProvider, ChatMessage, LLMConfig, LLMResponse, StreamCallback, StreamChunk } from "./types";

export class AnthropicProvider implements ILLMProvider {
  readonly name = "anthropic";
  private client: Anthropic;
  private defaultConfig: LLMConfig;

  constructor(apiKey?: string) {
    // Initialize Anthropic client
    this.client = new Anthropic({
      apiKey: apiKey || process.env.ANTHROPIC_API_KEY || ""
    });

    // Set default configuration
    this.defaultConfig = {
      model: "claude-3-5-sonnet-20241022", // Latest Claude model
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
      // Convert messages format for Anthropic API
      let systemMessage = "";
      const conversationMessages: Anthropic.MessageParam[] = [];

      for (const msg of messages) {
        if (msg.role === "system") {
          systemMessage += (systemMessage ? "\n\n" : "") + msg.content;
        } else {
          conversationMessages.push({
            role: msg.role,
            content: msg.content
          });
        }
      }

      const response = await this.client.messages.create({
        model: finalConfig.model,
        system: systemMessage || undefined,
        messages: conversationMessages,
        temperature: finalConfig.temperature || 0.7,
        max_tokens: finalConfig.maxTokens || 2000,
      });

      // Join all text blocks from the response
      const textBlocks = response.content.filter(block => block.type === "text");
      const content = textBlocks.length > 0
        ? textBlocks.map(block => block.text).join("")
        : "I apologize, but I couldn't generate a response at this time.";

      return {
        content,
        usage: response.usage ? {
          promptTokens: response.usage.input_tokens,
          completionTokens: response.usage.output_tokens,
          totalTokens: response.usage.input_tokens + response.usage.output_tokens,
        } : undefined
      };
    } catch (error) {
      console.error("Anthropic API Error:", error);
      throw new Error("Failed to generate AI response. Please check your Anthropic API key and try again.");
    }
  }

  async generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      const response = await this.client.messages.create({
        model: finalConfig.model,
        system: "Generate a short, descriptive title (max 6 words) for a conversation that starts with the following message. Respond only with the title, no quotes or additional text.",
        messages: [
          {
            role: "user",
            content: firstMessage
          }
        ],
        temperature: 0.3,
        max_tokens: 20,
      });

      // Join all text blocks from the response
      const textBlocks = response.content.filter(block => block.type === "text");
      const content = textBlocks.length > 0
        ? textBlocks.map(block => block.text).join("").trim()
        : "New Conversation";

      return content || "New Conversation";
    } catch (error) {
      console.error("Error generating title:", error);
      return "New Conversation";
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      // Check if API key is available without making an actual API call
      return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    } catch (error) {
      console.warn("Anthropic provider unavailable:", error);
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
    this.client = new Anthropic({ apiKey });
  }

  /**
   * Update the default configuration for this provider
   */
  updateDefaultConfig(config: Partial<LLMConfig>): void {
    this.defaultConfig = { ...this.defaultConfig, ...config };
  }

  /**
   * Generate streaming chat response with real-time token delivery
   */
  async generateStreamingChatResponse(
    messages: ChatMessage[],
    onChunk: StreamCallback,
    config?: Partial<LLMConfig>
  ): Promise<void> {
    const finalConfig = { ...this.defaultConfig, ...config };

    try {
      // Convert messages format for Anthropic API
      let systemMessage = "";
      const conversationMessages: Anthropic.MessageParam[] = [];

      for (const msg of messages) {
        if (msg.role === "system") {
          systemMessage += (systemMessage ? "\n\n" : "") + msg.content;
        } else {
          conversationMessages.push({
            role: msg.role,
            content: msg.content
          });
        }
      }

      const stream = await this.client.messages.create({
        model: finalConfig.model,
        system: systemMessage || undefined,
        messages: conversationMessages,
        temperature: finalConfig.temperature || 0.7,
        max_tokens: finalConfig.maxTokens || 2000,
        stream: true,
      });

      let accumulatedContent = "";
      
      for await (const chunk of stream) {
        if (chunk.type === "content_block_delta" && chunk.delta.type === "text_delta") {
          accumulatedContent += chunk.delta.text;
          
          const streamChunk: StreamChunk = {
            content: accumulatedContent,
            isComplete: false
          };
          
          onChunk(streamChunk);
        }
        
        // Check if stream is complete
        if (chunk.type === "message_stop") {
          const finalChunk: StreamChunk = {
            content: accumulatedContent,
            isComplete: true,
            usage: chunk.message?.usage ? {
              promptTokens: chunk.message.usage.input_tokens,
              completionTokens: chunk.message.usage.output_tokens,
              totalTokens: chunk.message.usage.input_tokens + chunk.message.usage.output_tokens,
            } : undefined
          };
          
          onChunk(finalChunk);
          break;
        }
      }
    } catch (error) {
      console.error("Anthropic Streaming Error:", error);
      throw new Error("Failed to generate streaming response. Please check your Anthropic API key and try again.");
    }
  }

  /**
   * Check if provider supports streaming
   */
  supportsStreaming(): boolean {
    return true;
  }
}