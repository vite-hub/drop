-- The snapshot of this migration leaves out the columns and tables that Drop stopped using. They stay in the database
-- until a later migration drops them, because the Worker that runs while this one deploys still reads the columns.
SELECT 1;
