# NightWatch

### Your Autonomous Overnight Software Maintenance Engineer

NightWatch is an AI-powered software maintenance platform designed to detect, prioritize, and resolve technical debt in GitHub repositories.

The goal is to build an autonomous engineering workflow that analyzes repositories, proposes fixes, verifies changes, and generates a morning maintenance report.

## Project Status

Active development - WeMakeDevs Night Shift Hackathon 2026.

## Currently Implemented

- React + Vite + TypeScript dashboard
- Fastify backend API
- API health monitoring
- System information endpoint
- Repository endpoint foundation
- Frontend and backend communication

## Planned Features

- GitHub repository integration
- SonarQube code quality analysis
- Omega durable workflow orchestration
- Tirion AI-powered code modifications
- Automated testing and verification
- PostgreSQL persistence and crash recovery
- Morning engineering reports

## Technology Stack

- Frontend: React, Vite, TypeScript
- Backend: Node.js, Fastify
- Orchestration: Omega
- Coding Agent: Tirion
- Code Quality: SonarQube
- Database: PostgreSQL, Prisma
- Development: npm workspaces, Docker

## Getting Started

### Prerequisites

- Node.js
- npm
- Git

### Installation

Clone the repository:

    git clone https://github.com/gauravirathod0307-png/NightWatch.git

    cd NightWatch

    npm install

### Start the frontend

    npm run dev --workspace=@nightcrew/web

Frontend: http://localhost:5173

### Start the backend

Open another terminal:

    npm run dev --workspace=@nightcrew/api

Backend: http://localhost:3000

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | API welcome message |
| GET | /health | API health check |
| GET | /api/system | System information |
| GET | /api/repositories | Repository data |

## Project Vision

1. Discover GitHub repositories.
2. Analyze code quality and technical debt.
3. Prioritize issues based on impact and risk.
4. Generate fixes using an AI coding agent.
5. Run tests and verify code quality.
6. Persist workflow state and recover from interruptions.
7. Generate a morning engineering report.

## Security

- Never commit API keys, access tokens, or passwords.
- Store secrets in local environment files.
- Use .env.example to document required configuration.
- Review AI-generated changes before merging into production branches.

## License

This project is licensed under the MIT License. See LICENSE.