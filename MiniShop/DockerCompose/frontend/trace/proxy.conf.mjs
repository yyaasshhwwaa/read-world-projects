// Used only by "ng serve" (development). The dev server answers for this app itself and passes
// everything else to the gateway: the APIs and the other three apps.
// GATEWAY_URL is http://localhost:80 when ng serve runs on your PC, and http://gateway:80 when it
// runs in a container on the minishop Docker network.
const target = process.env.GATEWAY_URL ?? 'http://localhost:80';

export default {
  '/api': { target },
  '/login': { target },
  '/products': { target },
  '/orders': { target },
};
