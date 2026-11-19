CREATE OR REPLACE FUNCTION public.claim_report_email_attachment_cleanup()
RETURNS TABLE (attachment_path TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH next_attachment AS (
    SELECT jobs.id
    FROM storage.objects AS objects
    JOIN public.report_email_jobs AS jobs
      ON jobs.report_bucket = objects.bucket_id AND jobs.report_path = objects.name
    WHERE objects.bucket_id = 'report-email-attachments'
      AND jobs.status IN ('sent', 'failed')
      AND jobs.available_at <= now()
    ORDER BY jobs.available_at, jobs.id
    FOR UPDATE OF jobs SKIP LOCKED
    LIMIT 1
  )
  -- A successful Storage API removal ends cleanup; a failed attempt becomes eligible again.
  UPDATE public.report_email_jobs AS jobs
  SET available_at = now() + interval '1 minute'
  FROM next_attachment
  WHERE jobs.id = next_attachment.id
  RETURNING jobs.report_path;
$$;

REVOKE ALL ON FUNCTION public.claim_report_email_attachment_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_report_email_attachment_cleanup() TO service_role;
