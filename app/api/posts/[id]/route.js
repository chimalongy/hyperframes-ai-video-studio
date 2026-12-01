import { NextResponse } from "next/server";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client
} from "@aws-sdk/client-s3";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 60;

const ACTIVE_STATUSES = new Set(["queued", "running", "cancel_requested"]);

async function responseData(response) {
  const raw = await response.text();
  try { return JSON.parse(raw); } catch { return { error: raw }; }
}

function responseError(data, fallback) {
  return data?.detail || data?.error || data?.message || fallback;
}

async function listPrefixKeys(client, bucket, prefix) {
  const keys = [];
  let continuationToken;
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix,
      ContinuationToken: continuationToken
    }));
    keys.push(...(page.Contents || []).map(item => item.Key).filter(Boolean));
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return keys;
}

async function deleteR2Keys(client, bucket, keys) {
  const uniqueKeys = [...new Set(keys.filter(key => typeof key === "string" && key.length > 0))];
  for (let offset = 0; offset < uniqueKeys.length; offset += 1000) {
    const response = await client.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: {
        Objects: uniqueKeys.slice(offset, offset + 1000).map(Key => ({ Key })),
        Quiet: true
      }
    }));
    if (response.Errors?.length) {
      const failures = response.Errors.map(item => `${item.Key || "unknown key"}: ${item.Message || item.Code || "delete failed"}`);
      throw new Error(`R2 could not delete all Post media: ${failures.join("; ")}`);
    }
  }
  return uniqueKeys.length;
}

export async function DELETE(_request, { params }) {
  let id;
  try {
    ({ id } = await params);
    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Post ID is required." }, { status: 400 });
    }

    const sql = db();
    const posts = await sql()`SELECT id,deleting_at FROM posts WHERE id=${id}`;
    if (!posts.length) return NextResponse.json({ error: "Post not found." }, { status: 404 });
    if (!posts[0].deleting_at) {
      const locked = await sql()`UPDATE posts SET deleting_at=NOW(),updated_at=NOW()
        WHERE id=${id} AND deleting_at IS NULL RETURNING id`;
      if (!locked.length) {
        return NextResponse.json({ error: "This Post is already being deleted. Retry in a moment." }, { status: 409 });
      }
    }

    const [sceneJobs, videoJobs] = await Promise.all([
      sql()`SELECT id,status FROM scene_generation_jobs WHERE post_id=${id}`,
      sql()`SELECT id,status,modal_call_id FROM video_jobs WHERE post_id=${id}`
    ]);

    const databaseUrl = process.env.DATABASE_URL;
    const workerBase = process.env.CLOUDFLARE_WORKFLOWS_URL?.replace(/\/+$/, "");
    const modalBase = process.env.MODAL_RENDER_API_URL?.replace(/\/+$/, "");

    for (const job of videoJobs) {
      if (!ACTIVE_STATUSES.has(job.status) || !job.modal_call_id) continue;
      if (!modalBase || !databaseUrl) {
        throw new Error("MODAL_RENDER_API_URL and DATABASE_URL are required to stop this Post's active render.");
      }
      const response = await fetch(`${modalBase}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: job.id, database_url: databaseUrl }),
        cache: "no-store"
      });
      const data = await responseData(response);
      if (!response.ok && response.status !== 409) {
        throw new Error(responseError(data, `Could not stop Modal render ${job.id}.`));
      }
    }

    const hasActiveJobs = [...sceneJobs, ...videoJobs].some(job => ACTIVE_STATUSES.has(job.status));
    if (hasActiveJobs) {
      if (!workerBase || !databaseUrl) {
        throw new Error("CLOUDFLARE_WORKFLOWS_URL and DATABASE_URL are required to stop this Post's active workflows.");
      }
      const response = await fetch(`${workerBase}/cancel-post`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ postId: id, config: { DATABASE_URL: databaseUrl } }),
        cache: "no-store"
      });
      const data = await responseData(response);
      if (!response.ok) {
        throw new Error(responseError(data, "Could not stop this Post's active workflows."));
      }
    }

    const currentVideoJobs = await sql()`SELECT id FROM video_jobs WHERE post_id=${id}`;
    const videoJobIds = currentVideoJobs.map(job => job.id);
    const assetRows = videoJobIds.length
      ? await sql()`SELECT DISTINCT asset.storage_key FROM video_job_assets AS asset
          JOIN video_jobs AS job ON job.id=asset.job_id
          WHERE job.post_id=${id} AND asset.storage_key IS NOT NULL`
      : [];
    const keys = assetRows.map(asset => asset.storage_key);

    if (videoJobIds.length) {
      const accountId = process.env.R2_ACCOUNT_ID;
      const accessKeyId = process.env.R2_ACCESS_KEY_ID;
      const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
      const bucket = process.env.R2_BUCKET || "hyperframes-ai-video-studio";
      if (!accountId || !accessKeyId || !secretAccessKey) {
        throw new Error("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are required to delete this Post's media.");
      }

      const client = new S3Client({
        region: "auto",
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey }
      });
      for (const jobId of videoJobIds) {
        keys.push(...await listPrefixKeys(client, bucket, `frameforge/jobs/${jobId}/`));
        keys.push(...await listPrefixKeys(client, bucket, `channels/frameforge/topics/${jobId}/audio/`));
      }
      await deleteR2Keys(client, bucket, keys);
    }

    const deleted = await sql()`DELETE FROM posts WHERE id=${id} RETURNING id`;
    if (!deleted.length) return NextResponse.json({ error: "Post was not found during final deletion." }, { status: 404 });
    return NextResponse.json({
      deleted: true,
      postId: id,
      deletedVideoJobs: videoJobIds.length
    });
  } catch (error) {
    console.error(`Could not delete Post${id ? ` ${id}` : ""}:`, error);
    return NextResponse.json({ error: error.message || "Could not delete Post and its media." }, { status: 500 });
  }
}
