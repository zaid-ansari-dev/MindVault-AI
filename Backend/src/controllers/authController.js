import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../config/database.js';
import { env } from '../config/env.js';
import {
  COOKIE_NAME,
  getAuthCookieOptions,
  getClearCookieOptions,
} from '../config/cookies.js';

const MIN_PASSWORD_LENGTH = 6;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;

function sanitizeUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  return rest;
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email },
    env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export const register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = normalizeEmail(email);

    if (!cleanName) {
      return res.status(400).json({ message: 'Name is required' });
    }
    if (cleanName.length > MAX_NAME_LENGTH) {
      return res.status(400).json({ message: 'Name is too long' });
    }
    if (!cleanEmail) {
      return res.status(400).json({ message: 'Email is required' });
    }
    if (cleanEmail.length > MAX_EMAIL_LENGTH) {
      return res.status(400).json({ message: 'Email is too long' });
    }
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ message: 'Password is required' });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    let user;
    try {
      user = await prisma.user.create({
        data: {
          name: cleanName,
          email: cleanEmail,
          password: hashedPassword,
        },
      });
    } catch (err) {
      if (err.code === 'P2002') {
        return res.status(400).json({ message: 'User already exists' });
      }
      throw err;
    }

    const token = signToken(user);
    res.cookie(COOKIE_NAME, token, getAuthCookieOptions());

    return res.status(201).json({
      message: 'User registered successfully',
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = normalizeEmail(email);

    if (!cleanEmail || typeof password !== 'string' || password.length === 0) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = signToken(user);
    res.cookie(COOKIE_NAME, token, getAuthCookieOptions());

    return res.status(200).json({
      message: 'Login successful',
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
};

export const logout = (req, res) => {
  res.clearCookie(COOKIE_NAME, getClearCookieOptions());
  return res.status(200).json({ message: 'Logged out successfully' });
};

export const getMe = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
    });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    return res.status(200).json(sanitizeUser(user));
  } catch (err) {
    next(err);
  }
};