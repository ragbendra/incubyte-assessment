import { setupServer } from 'msw/node';

// One MSW server for the whole suite. Tests add their own handlers with server.use().
export const server = setupServer();
