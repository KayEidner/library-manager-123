-- API keys for the film and game lookup, shared by all devices. Never sent back to a device.
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
