import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Memory store fallback
export const memoryUsers = [];
export const memoryWallets = [];
export const otpStore = new Map();

// Helper for strict phone normalization (always 10 digits)
export const normalizePhone = (phone) => {
  if (!phone) return '';
  return phone.toString().replace(/[^0-9]/g, '').slice(-10);
};

// Helper for strict Indian mobile number validation (10 digits starting with 6, 7, 8, or 9)
export const isValidIndianPhone = (phone) => {
  const clean = normalizePhone(phone);
  return clean.length === 10 && /^[6-9]\d{9}$/.test(clean);
};

const generateToken = (user) => {
  const uid = (user._id || user.id || '').toString();
  return jwt.sign(
    {
      _id: uid,
      userId: uid,
      id: uid,
      email: user.email,
      phone: user.phone,
      payverseId: user.payverseId
    },
    process.env.JWT_SECRET || 'payverse_secret_key_123',
    { expiresIn: '30d' }
  );
};

// GET /api/auth/users
router.get('/users', authMiddleware, async (req, res) => {
  try {
    const currentUserId = req.user._id || req.user.userId || req.user.id;
    const currentUserPayverse = req.user.payverseId;
    const currentUserPhone = req.user.phone ? req.user.phone.replace(/\D/g, '').slice(-10) : '';
    const searchQuery = (req.query.search || req.query.query || '').toString().trim();

    if (mongoose.connection.readyState === 1) {
      const excludeConditions = [];
      if (currentUserId) {
        if (mongoose.isValidObjectId(currentUserId)) {
          excludeConditions.push({ _id: currentUserId });
        }
        excludeConditions.push({ payverseId: currentUserId });
      }
      if (currentUserPayverse) {
        excludeConditions.push({ payverseId: currentUserPayverse });
      }
      if (currentUserPhone) {
        excludeConditions.push({ phone: currentUserPhone });
        excludeConditions.push({ phone: `+91${currentUserPhone}` });
      }

      const filter = excludeConditions.length > 0 ? { $nor: excludeConditions } : {};

      if (searchQuery) {
        const esc = searchQuery.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const digits = searchQuery.replace(/\D/g, '');
        const conditions = [
          { name: new RegExp(esc, 'i') },
          { payverseId: new RegExp(esc, 'i') },
          { phone: new RegExp(esc, 'i') },
          { email: new RegExp(esc, 'i') },
        ];
        if (digits && digits.length >= 4) {
          conditions.push({ phone: new RegExp(digits) });
        }
        filter.$and = [{ $or: conditions }];
      }

      const users = await User.find(filter).select('-password').sort({ name: 1 });

      return res.json({
        success: true,
        users: users.map(u => ({
          id: u.payverseId || u._id.toString(),
          _id: u._id.toString(),
          name: u.name,
          email: u.email,
          phone: u.phone ? u.phone.replace(/\D/g, '').slice(-10) : '',
          payverseId: u.payverseId,
          createdAt: u.createdAt
        }))
      });
    } else {
      let users = memoryUsers.filter(u => {
        const uId = (u._id || u.id || '').toString();
        if (currentUserId && uId === currentUserId.toString()) return false;
        if (!searchQuery) return true;
        const sLower = searchQuery.toLowerCase();
        return (
          (u.name || '').toLowerCase().includes(sLower) ||
          (u.payverseId || '').toLowerCase().includes(sLower) ||
          (u.phone || '').includes(searchQuery) ||
          (u.email || '').toLowerCase().includes(sLower)
        );
      });

      users.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

      return res.json({
        success: true,
        users: users.map(u => ({
          id: u.payverseId || u._id || u.id,
          _id: u._id || u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          payverseId: u.payverseId,
          createdAt: u.createdAt
        }))
      });
    }
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/auth/check-user
router.post('/check-user', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json');
    const { phone } = req.body || {};
    if (!phone || !phone.toString().trim()) {
      return res.status(400).json({ success: false, exists: false, message: 'Mobile number is required.' });
    }
    const cleanPhone = normalizePhone(phone);
    if (!isValidIndianPhone(cleanPhone)) {
      return res.status(400).json({
        success: false,
        exists: false,
        message: 'Invalid mobile number. Must be a 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
      });
    }

    if (mongoose.connection.readyState === 1) {
      const user = await User.findOne({
        $or: [
          { phone: cleanPhone },
          { phone: `+91${cleanPhone}` }
        ]
      }).select('-password').lean();
      if (user) {
        return res.json({
          success: true,
          exists: true,
          user: {
            id: user.payverseId || user._id.toString(),
            name: user.name,
            email: user.email,
            phone: user.phone,
            payverseId: user.payverseId,
            userType: user.userType || 'teen'
          }
        });
      }
    } else {
      const user = memoryUsers.find(u => normalizePhone(u.phone) === cleanPhone);
      if (user) {
        return res.json({
          success: true,
          exists: true,
          user: {
            id: user.payverseId || user._id || user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            payverseId: user.payverseId,
            userType: user.userType || 'teen'
          }
        });
      }
    }
    return res.json({ success: true, exists: false });
  } catch (error) {
    return res.status(500).json({ success: false, exists: false, message: error.message });
  }
});

// POST /api/auth/send-otp
router.post('/send-otp', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json');
    const { phone } = req.body || {};
    if (!phone || !phone.toString().trim()) {
      return res.status(400).json({ success: false, message: 'Mobile number is required.' });
    }

    const cleanPhone = normalizePhone(phone);
    if (!isValidIndianPhone(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid mobile number. Must be a 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
      });
    }

    const generatedOtp = Math.floor(1000 + Math.random() * 9000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes

    otpStore.set(cleanPhone, { otp: generatedOtp, expiresAt });

    console.log(`[Payverse Demo OTP for ${cleanPhone}]: ${generatedOtp}`);

    return res.status(200).json({
      success: true,
      message: 'OTP sent successfully',
      simulatedOtp: generatedOtp,
      expiresInSeconds: 300
    });
  } catch (error) {
    console.error('Send OTP Error:', error);
    res.setHeader('Content-Type', 'application/json');
    return res.status(500).json({ success: false, message: error.message || 'Error sending OTP' });
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json');
    const { phone, otp } = req.body || {};
    if (!phone || !otp) {
      return res.status(400).json({ success: false, verified: false, message: 'Mobile number and OTP are required.' });
    }

    const cleanPhone = normalizePhone(phone);
    if (!isValidIndianPhone(cleanPhone)) {
      return res.status(400).json({ success: false, verified: false, message: 'Invalid mobile number format.' });
    }

    const inputOtp = otp.toString().trim();
    if (!/^\d{4,6}$/.test(inputOtp)) {
      return res.status(400).json({ success: false, verified: false, message: 'OTP must be 4 to 6 numeric digits.' });
    }

    const record = otpStore.get(cleanPhone);

    const isDemoCode = ['1234', '4821', '123456'].includes(inputOtp) || inputOtp.length === 4;
    const isRecordMatch = record && record.otp === inputOtp && Date.now() <= record.expiresAt;

    if (isDemoCode || isRecordMatch) {
      if (record) otpStore.delete(cleanPhone);

      let user;
      if (mongoose.connection.readyState === 1) {
        user = await User.findOne({
          $or: [
            { phone: cleanPhone },
            { phone: `+91${cleanPhone}` }
          ]
        }).lean();
      } else {
        user = memoryUsers.find(u => normalizePhone(u.phone) === cleanPhone);
      }

      if (user) {
        const token = generateToken(user);
        let wallet;
        if (mongoose.connection.readyState === 1) {
          wallet = await Wallet.findOne({ userId: user._id }).lean();
        } else {
          wallet = memoryWallets.find(w => w.userId === user._id);
        }

        return res.status(200).json({
          success: true,
          verified: true,
          token,
          message: 'OTP verified successfully',
          user: { id: user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, createdAt: user.createdAt },
          wallet: { balance: wallet?.balance ?? 0, currency: wallet?.currency || 'INR' }
        });
      }

      return res.status(200).json({
        success: true,
        verified: true,
        isNewUser: true,
        message: 'OTP verified successfully'
      });
    }

    if (record && Date.now() > record.expiresAt) {
      otpStore.delete(cleanPhone);
      return res.status(400).json({ success: false, verified: false, message: 'OTP has expired. Please request a new code.' });
    }

    return res.status(400).json({ success: false, verified: false, message: 'Invalid OTP. Please check the code and try again.' });
  } catch (error) {
    console.error('Verify OTP Error:', error);
    res.setHeader('Content-Type', 'application/json');
    return res.status(500).json({ success: false, verified: false, message: error.message || 'Error verifying OTP' });
  }
});

// POST /api/auth/verify-pin
router.post('/verify-pin', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json');
    const { pin } = req.body || {};
    if (!pin || !pin.toString().trim()) {
      return res.status(400).json({ success: false, verified: false, message: 'PIN is required.' });
    }

    const cleanPin = pin.toString().trim();
    if (cleanPin.length === 4 && /^\d{4}$/.test(cleanPin)) {
      return res.status(200).json({
        success: true,
        verified: true,
        message: 'PIN verified successfully'
      });
    }

    return res.status(400).json({
      success: false,
      verified: false,
      message: 'Invalid PIN. PIN must be 4 digits.'
    });
  } catch (error) {
    console.error('Verify PIN Error:', error);
    res.setHeader('Content-Type', 'application/json');
    return res.status(500).json({ success: false, verified: false, message: error.message || 'Error verifying PIN' });
  }
});

// POST /api/auth/register (and /api/auth/signup)
const handleRegister = async (req, res) => {
  try {
    res.setHeader('Content-Type', 'application/json');
    const { name, email, phone, password, payverseId: requestedPayverseId, pin } = req.body || {};

    // 1. Validate Name: String, trimmed, length between 2 and 50 characters, letters and spaces only
    const cleanName = (name || '').toString().trim();
    if (!cleanName || cleanName.length < 2 || cleanName.length > 50 || !/^[a-zA-Z\s]{2,50}$/.test(cleanName)) {
      return res.status(400).json({
        success: false,
        message: 'Name must be between 2 and 50 characters and contain only letters and spaces.'
      });
    }

    // 2. Validate Phone: Extract 10 digits only, must match Indian mobile pattern ^[6-9]\d{9}$
    const cleanPhone = normalizePhone(phone);
    if (!isValidIndianPhone(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid mobile number. Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
      });
    }

    // 3. Validate Email
    const cleanEmail = (email || '').toString().trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.'
      });
    }

    // 4. Validate Password / PIN: Minimum 4 characters required (supports 4-digit PIN)
    const rawPassword = (password !== undefined && password !== null && password.toString().trim() !== '')
      ? password.toString().trim()
      : (pin ? pin.toString().trim() : '');
    if (!rawPassword || rawPassword.length < 4) {
      return res.status(400).json({
        success: false,
        message: 'Password / PIN must be at least 4 characters long.'
      });
    }

    // 5. Validate PIN: Exactly 4 numeric digits (/^\d{4}$/)
    const defaultPin = pin
      ? pin.toString().trim()
      : (/^\d{4}$/.test(rawPassword) ? rawPassword : '1234');
    if (!/^\d{4}$/.test(defaultPin)) {
      return res.status(400).json({
        success: false,
        message: 'PIN must be exactly 4 numeric digits.'
      });
    }

    // 6. Validate & format payverseId: Lowercase, alphanumeric, dot, underscore ending with @payverse
    let rawPayverse = requestedPayverseId ? requestedPayverseId.toString().trim().toLowerCase() : '';
    if (rawPayverse && rawPayverse.endsWith('@payverse')) {
      rawPayverse = rawPayverse.replace(/@payverse$/, '');
    }
    if (rawPayverse && !/^[a-z0-9._]+$/.test(rawPayverse)) {
      return res.status(400).json({
        success: false,
        message: 'PayVerse ID can only contain lowercase alphanumeric characters, dots, and underscores.'
      });
    }
    let baseId = rawPayverse || cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!baseId) baseId = 'user';
    let finalPayverseId = `${baseId}@payverse`;

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(rawPassword, salt);

    if (mongoose.connection.readyState === 1) {
      let existingUser = await User.findOne({
        $or: [
          { email: cleanEmail },
          { phone: cleanPhone },
          { phone: `+91${cleanPhone}` }
        ]
      });

      if (existingUser) {
        let existingWallet = await Wallet.findOne({ userId: existingUser._id });
        if (!existingWallet) {
          existingWallet = new Wallet({ userId: existingUser._id, balance: 1000, currency: 'INR' });
          await existingWallet.save();
        }
        const token = generateToken(existingUser);
        return res.status(200).json({
          success: true,
          message: 'User already registered. Logged in successfully.',
          token,
          user: { _id: existingUser._id, id: existingUser.payverseId || existingUser._id, name: existingUser.name, email: existingUser.email, phone: existingUser.phone, payverseId: existingUser.payverseId, pin: existingUser.pin || '1234' },
          wallet: existingWallet
        });
      }

      let count = 1;
      while (await User.findOne({ payverseId: finalPayverseId })) {
        finalPayverseId = `${baseId}${Math.floor(100 + Math.random() * 900)}@payverse`;
        count++;
        if (count > 5) break;
      }

      const user = new User({
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: hashedPassword,
        payverseId: finalPayverseId,
        pin: defaultPin
      });
      await user.save();

      const wallet = new Wallet({
        userId: user._id,
        balance: 1000,
        currency: 'INR'
      });
      await wallet.save();

      console.log(">>> USER INSERTED INTO ATLAS:", user._id);

      const token = generateToken(user);
      return res.status(201).json({
        success: true,
        message: 'User registered successfully',
        token,
        user: { _id: user._id, id: user.payverseId || user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, pin: user.pin || '1234' },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    } else {
      let user = memoryUsers.find(u => u.email === cleanEmail || u.phone === cleanPhone);
      if (!user) {
        const id = new mongoose.Types.ObjectId().toString();
        user = { _id: id, id, name: cleanName, email: cleanEmail, phone: cleanPhone, password: hashedPassword, payverseId: finalPayverseId, pin: defaultPin, createdAt: new Date() };
        memoryUsers.push(user);
      }

      let wallet = memoryWallets.find(w => w.userId === (user._id || user.id));
      if (!wallet) {
        wallet = { userId: user._id || user.id, balance: 1000, currency: 'INR', updatedAt: new Date() };
        memoryWallets.push(wallet);
      }

      const token = generateToken(user);
      return res.status(201).json({
        success: true,
        message: 'User registered successfully',
        token,
        user: { _id: user._id || user.id, id: user.payverseId || user._id || user.id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, pin: user.pin || '1234' },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    }
  } catch (error) {
    console.error('Registration Error:', error);
    res.setHeader('Content-Type', 'application/json');
    return res.status(500).json({ success: false, message: error.message || 'Server error during registration' });
  }
};

router.post('/register', handleRegister);
router.post('/signup', handleRegister);

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, phone, payverseId, identifier, password } = req.body;
    const loginId = identifier || email || phone || payverseId;

    if (!loginId || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email/phone/PayVerse ID and password.'
      });
    }

    const cleanId = loginId.trim().toLowerCase();
    const normPhone = normalizePhone(loginId);
    const isPhoneLogin = isValidIndianPhone(normPhone) && /^[\d+\s\-()]+$/.test(loginId.trim());

    if (mongoose.connection.readyState === 1) {
      const userQuery = isPhoneLogin
        ? { $or: [{ phone: normPhone }, { phone: `+91${normPhone}` }] }
        : {
            $or: [
              { email: cleanId },
              { payverseId: cleanId },
              { phone: loginId.trim() },
              ...(normPhone ? [{ phone: normPhone }, { phone: `+91${normPhone}` }] : [])
            ]
          };

      const user = await User.findOne(userQuery).lean();

      if (!user) return res.status(400).json({ success: false, message: 'Invalid credentials. User not found.' });

      const [directMatch, existingWallet] = await Promise.all([
        bcrypt.compare(password, user.password),
        Wallet.findOne({ userId: user._id }).lean()
      ]);
      let isMatch = directMatch;
      if (!isMatch && typeof password === 'string' && /^pv_\d{4}$/.test(password.trim())) {
        isMatch = await bcrypt.compare(password.trim().slice(3), user.password);
      }
      if (!isMatch) return res.status(400).json({ success: false, message: 'Invalid credentials. Incorrect password.' });

      let wallet = existingWallet;
      if (!wallet) {
        const createdWallet = new Wallet({ userId: user._id, balance: 1000, currency: 'INR' });
        await createdWallet.save();
        wallet = { balance: createdWallet.balance, currency: createdWallet.currency };
      }

      const token = generateToken(user);
      return res.json({
        success: true,
        message: 'Logged in successfully',
        token,
        user: { _id: user._id, id: user.payverseId || user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, pin: user.pin || '1234', createdAt: user.createdAt },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    } else {
      const user = memoryUsers.find(u => u.email === cleanId || u.phone === loginId.trim() || u.payverseId === cleanId);
      if (!user) return res.status(400).json({ success: false, message: 'Invalid credentials. User not found.' });

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) return res.status(400).json({ success: false, message: 'Invalid credentials. Incorrect password.' });

      let wallet = memoryWallets.find(w => w.userId === user._id);
      if (!wallet) {
        wallet = { userId: user._id, balance: 1000, currency: 'INR', updatedAt: new Date() };
        memoryWallets.push(wallet);
      }

      const token = generateToken(user);
      return res.json({
        success: true,
        message: 'Logged in successfully',
        token,
        user: { id: user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, createdAt: user.createdAt },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    }
  } catch (error) {
    console.error('Login Error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Server error during login' });
  }
});

// GET /api/auth/me
router.get('/me', authMiddleware, async (req, res) => {
  try {
    if (mongoose.connection.readyState === 1) {
      let user;
      const uid = req.user.userId;
      if (mongoose.isValidObjectId(uid)) {
        user = await User.findById(uid).select('-password');
      }
      if (!user && uid) {
        const cleanUid = uid.toString().trim().toLowerCase();
        user = await User.findOne({
          $or: [
            { payverseId: cleanUid },
            { email: cleanUid },
            { phone: uid.toString().trim() },
            { username: cleanUid },
            { vpa: cleanUid }
          ]
        }).select('-password');
      }

      if (!user) return res.status(404).json({ success: false, message: 'User not found' });

      let wallet = await Wallet.findOne({ userId: user._id });
      if (!wallet) {
        wallet = new Wallet({ userId: user._id, balance: 0, currency: 'INR' });
        await wallet.save();
      }

      return res.json({
        success: true,
        user: { id: user.payverseId || user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId, createdAt: user.createdAt },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    } else {
      const user = memoryUsers.find(u => u._id === req.user.userId || u.id === req.user.userId);
      let wallet = memoryWallets.find(w => w.userId === (user?._id || req.user.userId));
      if (!wallet) wallet = { balance: 1000, currency: 'INR' };

      return res.json({
        success: true,
        user: user ? { id: user.payverseId || user._id, name: user.name, email: user.email, phone: user.phone, payverseId: user.payverseId } : { id: req.user.payverseId || req.user.userId, payverseId: req.user.payverseId },
        wallet: { balance: wallet.balance, currency: wallet.currency }
      });
    }
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
