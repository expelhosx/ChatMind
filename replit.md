# Overview

This is a full-stack AI chat application built with React, Express, and TypeScript. The application provides a conversational interface where users can interact with an AI assistant powered by OpenAI's GPT-5 model. The system features a sidebar for conversation management, real-time message handling, and a modern UI built with shadcn/ui components.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Frontend Architecture

The frontend is built with React and TypeScript using Vite as the build tool. It follows a component-based architecture with:

- **UI Components**: Comprehensive set of reusable components from shadcn/ui library built on Radix UI primitives
- **Styling**: Tailwind CSS with a custom dark theme optimized for chat interfaces
- **State Management**: React Query (TanStack Query) for server state management and caching
- **Routing**: Wouter for lightweight client-side routing
- **Form Handling**: React Hook Form with Zod validation for type-safe form management

The main chat interface consists of:
- `ChatSidebar`: Manages conversation history and navigation
- `ChatMessages`: Displays conversation messages with typing indicators
- `ChatInput`: Handles message input with auto-resize functionality

## Backend Architecture

The backend is an Express.js server with TypeScript that provides:

- **REST API**: RESTful endpoints for conversation and message management
- **Storage Layer**: Abstracted storage interface with in-memory implementation (MemStorage)
- **AI Integration**: OpenAI API integration for chat completions and conversation title generation
- **Development Tools**: Vite integration for hot reloading in development mode

Key API endpoints:
- `GET/POST /api/conversations` - Conversation management
- `GET/POST /api/conversations/:id/messages` - Message operations

## Data Storage Solutions

The application uses an abstracted storage interface (`IStorage`) that currently implements in-memory storage but is designed to support database backends. The schema includes:

- **Users**: Basic user management with username/password
- **Conversations**: Chat sessions with titles and timestamps
- **Messages**: Individual messages with role-based attribution (user/assistant)

Database integration is configured for PostgreSQL using Drizzle ORM with schema definitions in the shared layer.

## Authentication and Authorization

The application has a basic user management system built into the storage layer, though authentication middleware is not currently implemented in the routes. The schema supports user authentication with username/password storage.

## External Dependencies

**Core Framework Dependencies**:
- React 18 with TypeScript for frontend development
- Express.js for backend API server
- Vite for build tooling and development server

**Database and ORM**:
- Drizzle ORM for type-safe database operations
- PostgreSQL as the target database (configured but not actively used)
- Neon Database serverless connector for cloud database connectivity

**AI Services**:
- OpenAI API for GPT-5 chat completions and conversation title generation
- Configured to use environment variables for API key management

**UI and Styling**:
- shadcn/ui component library built on Radix UI primitives
- Tailwind CSS for utility-first styling
- Lucide React for consistent iconography

**Development and Quality Tools**:
- TypeScript for type safety across the full stack
- React Query for efficient data fetching and caching
- Wouter for lightweight routing
- ESBuild for production bundling