import { useState, useEffect } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

interface ProviderSelectorProps {
  selectedProvider: string;
  onProviderChange: (provider: string) => void;
  className?: string;
  disabled?: boolean;
}

export function ProviderSelector({ 
  selectedProvider, 
  onProviderChange, 
  className = "",
  disabled = false 
}: ProviderSelectorProps) {
  const { data: providersData, isLoading } = useQuery<ProvidersResponse>({
    queryKey: ["/api/providers"],
  });

  const providers = providersData?.providers || [];
  const readyProviders = providers.filter(p => p.isReady);

  const selectedProviderData = providers.find(p => p.name === selectedProvider);

  return (
    <Select
      value={selectedProvider}
      onValueChange={onProviderChange}
      disabled={disabled || isLoading}
    >
      <SelectTrigger 
        className={`w-[200px] bg-background border-border hover:bg-muted/50 transition-colors ${className}`}
        data-testid="select-provider"
      >
        <div className="flex items-center gap-2 min-w-0">
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-medium truncate">
                {selectedProviderData?.displayName || "Selecionar modelo"}
              </span>
              {selectedProviderData && (
                <span className="text-xs text-muted-foreground truncate">
                  {selectedProviderData.description}
                </span>
              )}
            </div>
          )}
        </div>
      </SelectTrigger>
      <SelectContent 
        className="w-[240px] bg-background border-border"
        data-testid="provider-options"
      >
        {readyProviders.length === 0 ? (
          <div className="p-2 text-sm text-muted-foreground text-center">
            Nenhum provider disponível
          </div>
        ) : (
          readyProviders.map((provider) => (
            <SelectItem
              key={provider.name}
              value={provider.name}
              className="flex flex-col items-start p-3 cursor-pointer hover:bg-muted/50 focus:bg-muted/50"
              data-testid={`option-${provider.name}`}
            >
              <div className="flex flex-col gap-1 w-full">
                <div className="flex items-center justify-between w-full">
                  <span className="font-medium text-sm">
                    {provider.displayName}
                  </span>
                  {provider.isDefault && (
                    <span className="text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">
                      Padrão
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground">
                  {provider.description}
                </span>
                <span className="text-xs text-muted-foreground/70">
                  {provider.model}
                </span>
              </div>
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  );
}