import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ApiError } from './api';
import './styles.css';
const client = new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 2 && e instanceof ApiError && (e.status === 0 || e.status >= 500) } } });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
