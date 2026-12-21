FROM node:26-alpine
WORKDIR /app
RUN apk add --no-cache openssl
COPY . .
RUN npm install --no-audit --no-fund \
 && npm run db:generate
ENV NODE_ENV=production
EXPOSE 3000
CMD ["sh", "-c", "npm run db:deploy && npm start"]
