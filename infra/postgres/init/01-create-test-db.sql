-- Runs once, on first container start (empty volume).
-- A separate database for the automated test suite, so tests never touch dev data.
CREATE DATABASE rewards_test;
