import type { ILLMProvider, LLMProviderRegistry, ChatMessage, LLMConfig, LLMResponse } from "./types";

class ProviderRegistry implements LLMProviderRegistry {
  private providers: Map<string, ILLMProvider> = new Map();
  private defaultProvider: string | null = null;

  register(provider: ILLMProvider): void {
    this.providers.set(provider.name, provider);
    
    // Set as default if it's the first provider or if no default is set
    if (!this.defaultProvider || this.providers.size === 1) {
      this.defaultProvider = provider.name;
    }
  }

  get(name: string): ILLMProvider | undefined {
    return this.providers.get(name);
  }

  getDefault(): ILLMProvider {
    if (!this.defaultProvider || !this.providers.has(this.defaultProvider)) {
      throw new Error("No default LLM provider configured");
    }
    return this.providers.get(this.defaultProvider)!;
  }

  setDefault(name: string): void {
    if (!this.providers.has(name)) {
      throw new Error(`Provider "${name}" is not registered`);
    }
    this.defaultProvider = name;
  }

  listAvailable(): string[] {
    return Array.from(this.providers.keys());
  }

  async listReady(): Promise<string[]> {
    const ready: string[] = [];
    for (const [name, provider] of Array.from(this.providers.entries())) {
      try {
        if (await provider.isAvailable()) {
          ready.push(name);
        }
      } catch (error) {
        console.warn(`Provider ${name} availability check failed:`, error);
      }
    }
    return ready;
  }
}

// Global registry instance
export const providerRegistry = new ProviderRegistry();

/**
 * Convenience functions that use the default provider
 */
export async function generateChatResponse(
  messages: ChatMessage[],
  config?: Partial<LLMConfig>,
  providerName?: string
): Promise<LLMResponse> {
  const provider = providerName 
    ? providerRegistry.get(providerName)
    : providerRegistry.getDefault();
    
  if (!provider) {
    throw new Error(`Provider "${providerName}" not found`);
  }

  return provider.generateChatResponse(messages, config);
}

export async function generateConversationTitle(
  firstMessage: string,
  config?: Partial<LLMConfig>,
  providerName?: string
): Promise<string> {
  const provider = providerName 
    ? providerRegistry.get(providerName)
    : providerRegistry.getDefault();
    
  if (!provider) {
    throw new Error(`Provider "${providerName}" not found`);
  }

  return provider.generateConversationTitle(firstMessage, config);
}

/**
 * Get information about available providers
 */
export function getAvailableProviders(): string[] {
  return providerRegistry.listAvailable();
}

export function getDefaultProvider(): string {
  return providerRegistry.getDefault().name;
}

export function setDefaultProvider(name: string): void {
  providerRegistry.setDefault(name);
}

/**
 * Initialize providers (to be called during server startup)
 */
export async function initializeProviders(): Promise<void> {
  // This function will be called to load and register all available providers
  // For now, we'll just ensure the default provider is available
  const readyProviders = await providerRegistry.listReady();
  
  if (readyProviders.length === 0) {
    console.warn("No LLM providers are ready. Please check your configuration.");
  } else {
    console.log(`LLM providers ready: ${readyProviders.join(", ")}`);
  }
}

// Registry is already exported above as const export