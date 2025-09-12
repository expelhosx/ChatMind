import { useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { ChatMessages } from "@/components/chat/chat-messages";
import { ChatInput } from "@/components/chat/chat-input";
import { ProviderSelector } from "@/components/chat/provider-selector";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useProviderSelection } from "@/lib/provider-context";
import type { Conversation, Message } from "@shared/schema";
import { Menu, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Chat() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const conversationId = params.conversationId;
  const { selectedProvider, setSelectedProvider } = useProviderSelection();

  // Fetch conversations
  const { data: conversations = [], isLoading: conversationsLoading } = useQuery<Conversation[]>({
    queryKey: ["/api/conversations"],
  });

  // Fetch messages for current conversation
  const { data: messages = [], isLoading: messagesLoading } = useQuery<Message[]>({
    queryKey: ["/api/conversations", conversationId, "messages"],
    enabled: !!conversationId,
  });

  // Create new conversation
  const createConversationMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/conversations", {
        title: "New Conversation"
      });
      return response.json();
    },
    onSuccess: (newConversation: Conversation) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      setLocation(`/chat/${newConversation.id}`);
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to create new conversation",
        variant: "destructive",
      });
    },
  });

  // Send message
  const sendMessageMutation = useMutation({
    mutationFn: async (content: string) => {
      if (!conversationId) {
        throw new Error("No conversation selected");
      }
      const response = await apiRequest("POST", `/api/conversations/${conversationId}/messages`, {
        content,
        provider: selectedProvider
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", conversationId, "messages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to send message",
        variant: "destructive",
      });
    },
  });

  // Clear all conversations
  const clearConversationsMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("DELETE", "/api/conversations");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      setLocation("/");
      toast({
        title: "Success",
        description: "All conversations cleared",
      });
    },
    onError: () => {
      toast({
        title: "Error", 
        description: "Failed to clear conversations",
        variant: "destructive",
      });
    },
  });

  const handleNewChat = () => {
    createConversationMutation.mutate();
  };

  const handleSendMessage = (content: string) => {
    if (!conversationId) {
      // Create new conversation first
      createConversationMutation.mutate();
      return;
    }
    sendMessageMutation.mutate(content);
  };

  const handleClearConversations = () => {
    clearConversationsMutation.mutate();
  };

  const handleSelectConversation = (id: string) => {
    setLocation(`/chat/${id}`);
    setSidebarOpen(false);
  };

  return (
    <div className="flex h-screen bg-background dark">
      {/* Sidebar */}
      <ChatSidebar
        conversations={conversations}
        currentConversationId={conversationId}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onClearConversations={handleClearConversations}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        isLoading={conversationsLoading}
      />

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex h-16 items-center justify-between px-4 border-b border-border bg-background">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setSidebarOpen(true)}
              data-testid="button-open-sidebar"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <h2 className="text-lg font-semibold text-foreground">ChatGPT</h2>
          </div>
          
          {/* Provider Selector - Center */}
          <div className="hidden md:flex flex-1 justify-center max-w-sm">
            <ProviderSelector
              selectedProvider={selectedProvider}
              onProviderChange={setSelectedProvider}
              disabled={sendMessageMutation.isPending}
            />
          </div>
          
          <div className="flex items-center gap-2">
            {/* Mobile Provider Selector */}
            <div className="md:hidden">
              <ProviderSelector
                selectedProvider={selectedProvider}
                onProviderChange={setSelectedProvider}
                disabled={sendMessageMutation.isPending}
                className="w-[140px]"
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleNewChat}
              disabled={createConversationMutation.isPending}
              data-testid="button-new-chat"
            >
              <Plus className="h-5 w-5" />
            </Button>
          </div>
        </header>

        {/* Messages */}
        <ChatMessages
          messages={messages}
          isLoading={messagesLoading}
          isGenerating={sendMessageMutation.isPending}
        />

        {/* Input */}
        <ChatInput
          onSendMessage={handleSendMessage}
          disabled={sendMessageMutation.isPending}
        />
      </div>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          data-testid="sidebar-overlay"
        />
      )}
    </div>
  );
}
