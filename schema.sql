-- SQL Schema for Supabase / PostgreSQL

-- Create block_type enum
CREATE TYPE block_type_enum AS ENUM ('focus', 'rest', 'transition', 'micro_action');

-- Create users table (if not already existing/managed by Supabase auth.users)
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Create time_blocks table
CREATE TABLE IF NOT EXISTS time_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    block_type block_type_enum NOT NULL,
    order_index INTEGER NOT NULL,
    scheduled_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Indices for performance
CREATE INDEX IF NOT EXISTS idx_time_blocks_user_date ON time_blocks(user_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_time_blocks_order ON time_blocks(user_id, scheduled_date, order_index);
