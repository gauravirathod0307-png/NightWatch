
const API_BASE_URL = "http://localhost:3000";

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
}

export interface SystemResponse {
  name: string;
  version: string;
  environment: string;
  status: string;
  uptimeSeconds: number;
  nodeVersion: string;
  integrations: {
    github: string;
    sonarQube: string;
    tirion: string;
    omega: string;
    database: string;
  };
  timestamp: string;
}

export interface RepositoryResponse {
  total: number;
  repositories: unknown[];
  message: string;
}

async function apiRequest<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`);

  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const checkApiHealth = () =>
  apiRequest<HealthResponse>("/health");

export const getSystemInfo = () =>
  apiRequest<SystemResponse>("/api/system");

export const getRepositories = () =>
  apiRequest<RepositoryResponse>("/api/repositories");
