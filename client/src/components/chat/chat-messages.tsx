import { useEffect, useRef } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { TypingIndicator } from "./typing-indicator";
import type { Message } from "@shared/schema";
import { Bot, User } from "lucide-react";
import { cn } from "@/lib/utils";

interface ChatMessagesProps {
  messages: Message[];
  isLoading: boolean;
  isGenerating: boolean;
}

export function ChatMessages({ messages, isLoading, isGenerating }: ChatMessagesProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isGenerating]);

  if (isLoading) {
    return (
      <main className="flex-1 overflow-auto" style={{ backgroundColor: "var(--chat-background)" }}>
        <div className="max-w-4xl mx-auto p-4 space-y-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex justify-start items-start gap-3">
              <Skeleton className="w-8 h-8 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-4 w-32" />
              </div>
            </div>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 overflow-auto" style={{ backgroundColor: "var(--chat-background)" }}>
      <div className="max-w-4xl mx-auto p-4 space-y-6">
        {messages.length === 0 && !isGenerating ? (
          // Welcome Message
          <div className="text-center py-8">
            <div className="w-12 h-12 mx-auto mb-4 bg-primary rounded-full flex items-center justify-center">
              <Bot className="text-primary-foreground text-xl" />
            </div>
            <h1 className="text-2xl font-semibold text-foreground mb-2">How can I help you today?</h1>
            <p className="text-muted-foreground">Ask me anything, and I'll do my best to provide helpful answers.</p>
          </div>
        ) : (
          messages.map((message, index) => (
            <div
              key={message.id}
              className={cn(
                "flex gap-3",
                message.role === "user" ? "justify-end" : "justify-start items-start"
              )}
              data-testid={`message-${message.role}-${index}`}
            >
              {message.role === "assistant" && (
                <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center flex-shrink-0 mt-1">
                  <Bot className="text-primary-foreground text-sm" />
                </div>
              )}
              
              <div
                className={cn(
                  "message-bubble rounded-2xl px-4 py-3",
                  message.role === "user"
                    ? "rounded-br-md text-white"
                    : "rounded-bl-md"
                )}
                style={{
                  backgroundColor: message.role === "user" ? "var(--user-message)" : "var(--ai-message)"
                }}
              >
                <p className={cn(
                  "leading-relaxed whitespace-pre-wrap",
                  message.role === "user" ? "text-white" : "text-foreground"
                )}>
                  {message.content}
                </p>
              </div>

              {message.role === "user" && (
                <div className="w-8 h-8 bg-[var(--user-message)] rounded-full flex items-center justify-center flex-shrink-0 mt-1">
                  <User className="text-white text-sm" />
                </div>
              )}
            </div>
          ))
        )}

        {/* Typing Indicator */}
        {isGenerating && (
          <div className="flex justify-start items-start gap-3">
            <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center flex-shrink-0 mt-1">
              <Bot className="text-primary-foreground text-sm" />
            </div>
            <div 
              className="message-bubble rounded-2xl rounded-bl-md px-4 py-3"
              style={{ backgroundColor: "var(--ai-message)" }}
            >
              <TypingIndicator />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
    </main>
  );
}
