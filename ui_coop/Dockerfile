# Stage 1: Cached dependency layer (only rebuilds when package*.json changes)
FROM node:24-slim AS deps
WORKDIR /app

COPY package*.json ./
RUN npm ci

# Stage 2: Build the Solid client application
FROM deps AS builder

# Public build-time environment variables embedded into client bundle
ARG VITE_API_URL
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_STRIPE_PUBLISHABLE_KEY
ARG VITE_ADSENSE_CLIENT_ID
ARG VITE_ADSENSE_SLOT_HOME_HERO
ARG VITE_ADSENSE_SLOT_SEARCH_TOP
ARG VITE_ADSENSE_SLOT_LISTING_SIDEBAR
ARG VITE_ADSENSE_TEST_MODE

ENV VITE_API_URL=$VITE_API_URL
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
ENV VITE_STRIPE_PUBLISHABLE_KEY=$VITE_STRIPE_PUBLISHABLE_KEY
ENV VITE_ADSENSE_CLIENT_ID=$VITE_ADSENSE_CLIENT_ID
ENV VITE_ADSENSE_SLOT_HOME_HERO=$VITE_ADSENSE_SLOT_HOME_HERO
ENV VITE_ADSENSE_SLOT_SEARCH_TOP=$VITE_ADSENSE_SLOT_SEARCH_TOP
ENV VITE_ADSENSE_SLOT_LISTING_SIDEBAR=$VITE_ADSENSE_SLOT_LISTING_SIDEBAR
ENV VITE_ADSENSE_TEST_MODE=$VITE_ADSENSE_TEST_MODE

COPY . .
RUN npm run build

# Stage 3: Serve the static client build
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/client /usr/share/nginx/html
COPY docker-entrypoint/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-runtime-config.sh && chmod +x /docker-entrypoint.d/40-runtime-config.sh
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
