import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import dns from 'node:dns';

// Fix DNS SRV resolution for MongoDB Atlas on Windows environments
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (e) {
  console.warn('Could not set custom DNS servers:', e.message);
}

import authRoutes from './routes/auth.js';
import walletRoutes from './routes/wallet.js';
import transactionRoutes from './routes/transaction.js';
import userRoutes from './routes/users.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGO_URI || process.env.MONGODB_URI || 'mongodb+srv://payverse_admin:Payverse123@cluster0.pbs3sz9.mongodb.net/payverse?retryWrites=true&w=majority&appName=Cluster0';

// Explicit Mongoose Connection Event Listeners
mongoose.connection.on('connected', () => console.log('>>> CONNECTED TO MONGO ATLAS DB <<<'));
mongoose.connection.on('error', (err) => console.error('>>> MONGO ATLAS CONNECTION ERROR:', err));

// Middleware - Explicit CORS configuration with pre-flight options handling
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.options(/.*/, cors());

app.use(express.json());

// Explicit JSON Content-Type middleware for API endpoints
app.use('/api', (req, res, next) => {
  res.setHeader('Content-Type', 'application/json');
  next();
});

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'PayVerse Backend API Server Running',
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    dbHost: mongoose.connection.host || 'none'
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/contacts', userRoutes);
app.use('/api/user', userRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/transactions', transactionRoutes);

// Connect to MongoDB Atlas with connection pooling and fast timeout before accepting requests
const connectDB = async () => {
  try {
    console.log('Connecting to MongoDB Atlas using process.env.MONGODB_URI...');
    await mongoose.connect(MONGODB_URI, {
      maxPoolSize: 10,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      heartbeatFrequencyMS: 10000
    });
  } catch (err) {
    console.error('>>> MONGO ATLAS CONNECTION ERROR:', err.message || err);
  }
};

const startServer = async () => {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`🚀 PayVerse Backend Server listening on http://localhost:${PORT}`);
  });
};

startServer();
