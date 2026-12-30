export const onRequest = () =>
  new Response('Not Found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
