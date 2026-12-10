import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    index: true,
    lowercase: true,
    trim: true
  },
  phone: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true
  },
  password: {
    type: String,
    required: true,
    minlength: 4
  },
  payverseId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    lowercase: true,
    trim: true
  },
  pin: {
    type: String,
    default: '1234',
    minlength: 4,
    trim: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

userSchema.index({ phone: 1, email: 1, payverseId: 1 });

const User = mongoose.models.User || mongoose.model('User', userSchema);

export default User;
