import type { RequestHandler } from 'express';

/**
 * Lets a page on any other address call the API. Safe, because logins travel in a header that
 * our own code adds, never in cookies that a browser would send by itself.
 */
export const allowAnyOrigin: RequestHandler = (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method !== 'OPTIONS') return next();
  // The browser's question before a request with a token or a JSON body.
  res.set('Access-Control-Allow-Methods', 'GET, POST');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.sendStatus(204);
};
