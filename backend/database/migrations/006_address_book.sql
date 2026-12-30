-- Previously stored addresses stay in the address book until the customer removes them.
ALTER TABLE addresses ADD COLUMN is_saved TINYINT(1) NOT NULL DEFAULT 1;
