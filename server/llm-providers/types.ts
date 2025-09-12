export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface LLMConfig {
  model: string;
  temperature?: number;
  maxTokens?: number;
  [key: string]: any; // Allow provider-specific configuration
}

export interface LLMResponse {
  content: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface ILLMProvider {
  /**
   * The name of the provider (e.g., "openai", "anthropic", "gemini")
   */
  readonly name: string;

  /**
   * Generate a chat response based on conversation history
   */
  generateChatResponse(
    messages: ChatMessage[],
    config?: Partial<LLMConfig>
  ): Promise<LLMResponse>;

  /**
   * Generate a short title for a conversation based on the first message
   */
  generateConversationTitle(
    firstMessage: string,
    config?: Partial<LLMConfig>
  ): Promise<string>;

  /**
   * Check if the provider is properly configured and ready to use
   */
  isAvailable(): Promise<boolean>;

  /**
   * Get the default configuration for this provider
   */
  getDefaultConfig(): LLMConfig;
}

export interface LLMProviderRegistry {
  register(provider: ILLMProvider): void;
  get(name: string): ILLMProvider | undefined;
  getDefault(): ILLMProvider;
  setDefault(name: string): void;
  listAvailable(): string[];
}

export type ProviderName = "openai" | "anthropic" | "gemini" | "xai" | "huggingface" | "ollama";

export interface ProviderConfig {
  name: ProviderName;
  enabled: boolean;
  config: LLMConfig;
  apiKey?: string;
}