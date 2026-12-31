-- Additive: daily / weekly / monthly scan frequency. Existing rows stay weekly.
ALTER TABLE "scan_schedules" ADD COLUMN "frequency" text DEFAULT 'weekly' NOT NULL;--> statement-breakpoint
ALTER TABLE "scan_schedules" ADD COLUMN "day_of_month" integer;--> statement-breakpoint
ALTER TABLE "scan_schedules" ADD CONSTRAINT "scan_schedules_frequency_valid" CHECK ("scan_schedules"."frequency" in ('daily', 'weekly', 'monthly'));--> statement-breakpoint
ALTER TABLE "scan_schedules" ADD CONSTRAINT "scan_schedules_day_of_month_range" CHECK ("scan_schedules"."day_of_month" is null or "scan_schedules"."day_of_month" between 1 and 31);--> statement-breakpoint
ALTER TABLE "scan_schedules" ADD CONSTRAINT "scan_schedules_monthly_day_required" CHECK ("scan_schedules"."frequency" <> 'monthly' or "scan_schedules"."day_of_month" is not null);--> statement-breakpoint
CREATE FUNCTION public.next_daily_scan_run(
  p_minute_of_day integer,
  p_time_zone text,
  p_after timestamp with time zone
)
RETURNS timestamp with time zone
LANGUAGE sql
STABLE
STRICT
AS $$
  WITH localized AS (
    SELECT p_after AT TIME ZONE p_time_zone AS local_after
  ),
  candidate AS (
    SELECT
      local_after,
      date_trunc('day', local_after)
        + make_interval(mins => p_minute_of_day) AS local_candidate
    FROM localized
  )
  SELECT (
    CASE
      WHEN local_candidate > local_after THEN local_candidate
      ELSE local_candidate + interval '1 day'
    END
  ) AT TIME ZONE p_time_zone
  FROM candidate;
$$;--> statement-breakpoint
CREATE FUNCTION public.next_monthly_scan_run(
  p_day_of_month integer,
  p_minute_of_day integer,
  p_time_zone text,
  p_after timestamp with time zone
)
RETURNS timestamp with time zone
LANGUAGE sql
STABLE
STRICT
AS $$
  WITH localized AS (
    SELECT p_after AT TIME ZONE p_time_zone AS local_after
  ),
  this_month AS (
    SELECT
      local_after,
      date_trunc('month', local_after) AS month_start
    FROM localized
  ),
  candidate AS (
    SELECT
      local_after,
      month_start
        + (
          least(
            p_day_of_month,
            extract(day from (month_start + interval '1 month - 1 day'))::integer
          ) - 1
        ) * interval '1 day'
        + make_interval(mins => p_minute_of_day) AS local_candidate,
      month_start
    FROM this_month
  ),
  next_month AS (
    SELECT
      local_after,
      local_candidate,
      (month_start + interval '1 month') AS next_month_start
    FROM candidate
  )
  SELECT (
    CASE
      WHEN local_candidate > local_after THEN local_candidate
      ELSE
        next_month_start
          + (
            least(
              p_day_of_month,
              extract(day from (next_month_start + interval '1 month - 1 day'))::integer
            ) - 1
          ) * interval '1 day'
          + make_interval(mins => p_minute_of_day)
    END
  ) AT TIME ZONE p_time_zone
  FROM next_month;
$$;--> statement-breakpoint
CREATE FUNCTION public.next_scan_run(
  p_frequency text,
  p_day_of_week integer,
  p_day_of_month integer,
  p_minute_of_day integer,
  p_time_zone text,
  p_after timestamp with time zone
)
RETURNS timestamp with time zone
LANGUAGE sql
STABLE
AS $$
  SELECT CASE p_frequency
    WHEN 'daily' THEN public.next_daily_scan_run(
      p_minute_of_day,
      p_time_zone,
      p_after
    )
    WHEN 'monthly' THEN public.next_monthly_scan_run(
      coalesce(p_day_of_month, 1),
      p_minute_of_day,
      p_time_zone,
      p_after
    )
    ELSE public.next_weekly_scan_run(
      p_day_of_week,
      p_minute_of_day,
      p_time_zone,
      p_after
    )
  END;
$$;