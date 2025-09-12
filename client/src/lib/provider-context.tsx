import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

interface Provider {
  name: string;
  displayName: string;
  description: string;
  model: string;
  isReady: boolean;
  isDefault: boolean;
}

interface ProvidersResponse {
  providers: Provider[];
  defaultProvider: string;
}

interface ProviderContextType {
  selectedProvider: string;
  setSelectedProvider: (provider: string) => void;
  providers: Provider[];
  isLoadingProviders: boolean;
  getReadyProviders: () => Provider[];
  getCurrentProvider: () => Provider | undefined;
}

const ProviderContext = createContext<ProviderContextType | undefined>(undefined);

const STORAGE_KEY = "chatgpt-clone-selected-provider";

interface ProviderProviderProps {
  children: ReactNode;
}

export function ProviderProvider({ children }: ProviderProviderProps) {
  const [selectedProvider, setSelectedProviderState] = useState<string>("");

  // Fetch providers from API
  const { data: providersData, isLoading: isLoadingProviders } = useQuery<ProvidersResponse>({
    queryKey: ["/api/providers"],
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  const providers = providersData?.providers || [];
  const readyProviders = providers.filter(p => p.isReady);

  // Initialize selected provider from localStorage or default
  useEffect(() => {
    if (providersData && readyProviders.length > 0) {
      const savedProvider = localStorage.getItem(STORAGE_KEY);
      
      // Check if saved provider is available
      if (savedProvider && readyProviders.some(p => p.name === savedProvider)) {
        setSelectedProviderState(savedProvider);
      } else {
        // Fallback to default provider or first ready provider
        const defaultProvider = providersData.defaultProvider;
        const fallbackProvider = readyProviders.some(p => p.name === defaultProvider) 
          ? defaultProvider 
          : readyProviders[0]?.name || "";
        
        setSelectedProviderState(fallbackProvider);
        
        // Update localStorage with the fallback
        if (fallbackProvider) {
          localStorage.setItem(STORAGE_KEY, fallbackProvider);
        }
      }
    }
  }, [providersData, readyProviders]);

  const setSelectedProvider = (provider: string) => {
    // Validate that the provider is available
    if (readyProviders.some(p => p.name === provider)) {
      setSelectedProviderState(provider);
      localStorage.setItem(STORAGE_KEY, provider);
    } else {
      console.warn(`Provider "${provider}" is not available`);
    }
  };

  const getReadyProviders = () => readyProviders;

  const getCurrentProvider = () => {
    return providers.find(p => p.name === selectedProvider);
  };

  const contextValue: ProviderContextType = {
    selectedProvider,
    setSelectedProvider,
    providers,
    isLoadingProviders,
    getReadyProviders,
    getCurrentProvider,
  };

  return (
    <ProviderContext.Provider value={contextValue}>
      {children}
    </ProviderContext.Provider>
  );
}

export function useProvider() {
  const context = useContext(ProviderContext);
  if (context === undefined) {
    throw new Error("useProvider must be used within a ProviderProvider");
  }
  return context;
}

// Hook for getting the selected provider name easily
export function useSelectedProvider() {
  const { selectedProvider } = useProvider();
  return selectedProvider;
}

// Hook for provider selection logic
export function useProviderSelection() {
  const { selectedProvider, setSelectedProvider, getReadyProviders } = useProvider();
  
  return {
    selectedProvider,
    setSelectedProvider,
    readyProviders: getReadyProviders(),
  };
}