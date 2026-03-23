FROM node:24-alpine

WORKDIR /app

# Install dependencies first (layer cache)
COPY package*.json ./
RUN npm install --production

# Copy app source
COPY . .

# Create runtime directories
RUN mkdir -p db sessions uploads

EXPOSE 3001

CMD ["node", "server.js"]
