# Compile TypeScript files into native JavaScript scripts
npm run build

# Make the script executable (Mac/Linux only)
chmod +x dist/index.js

# Globally symlink the runtime binary to your local package path environment variables
npm link

# Start your interactive developer conversation loop session
agent-code --mode default