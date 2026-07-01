import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { S3Client, paginateListObjectsV2 } from '@aws-sdk/client-s3';

const BYTES_PER_MB = 1024 * 1024;

export function parseArgs(argv) {
  const args = argv.slice(2);

  if (args.length === 0) {
    return null;
  }

  const first = args[0];

  if (first.startsWith('s3://')) {
    const withoutScheme = first.slice('s3://'.length);
    const slashIndex = withoutScheme.indexOf('/');

    if (slashIndex === -1) {
      return { bucket: withoutScheme, prefix: '' };
    }

    return {
      bucket: withoutScheme.slice(0, slashIndex),
      prefix: withoutScheme.slice(slashIndex + 1),
    };
  }

  return {
    bucket: first,
    prefix: args.slice(1).join(' '),
  };
}

export function isStandardStorage(object) {
  return !object.StorageClass || object.StorageClass === 'STANDARD';
}

function formatMb(bytes) {
  return (bytes / BYTES_PER_MB).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function printUsage() {
  console.error('Uso: npm run tamanho-midias -- <bucket> [prefix]');
  console.error('     npm run tamanho-midias -- s3://<bucket>/<prefix>');
}

function formatS3Error(error, bucket) {
  const code = error.name || error.Code;

  if (code === 'NoSuchBucket') {
    return `Bucket não encontrado: ${bucket}`;
  }

  if (code === 'AccessDenied') {
    return `Sem permissão s3:ListBucket em ${bucket}`;
  }

  return error.message || String(error);
}

async function sumStandardBytes(s3, bucket, prefix) {
  let totalBytes = 0;
  let count = 0;

  for await (const page of paginateListObjectsV2(
    { client: s3 },
    { Bucket: bucket, Prefix: prefix || undefined },
  )) {
    for (const object of page.Contents ?? []) {
      if (object.Key?.endsWith('/')) {
        continue;
      }

      if (!isStandardStorage(object)) {
        continue;
      }

      totalBytes += object.Size ?? 0;
      count += 1;
    }
  }

  return { totalBytes, count };
}

async function main() {
  const parsed = parseArgs(process.argv);

  if (!parsed?.bucket) {
    printUsage();
    process.exit(1);
  }

  const { bucket, prefix } = parsed;
  const region =
    process.env.AWS_REGION ||
    process.env.AWS_DEFAULT_REGION ||
    'us-east-1';
  const s3 = new S3Client({ region });

  try {
    const { totalBytes, count } = await sumStandardBytes(s3, bucket, prefix);

    console.log(`Bucket: ${bucket}`);
    console.log(`Prefix: ${prefix || '(raiz)'}`);
    console.log(`Objetos STANDARD: ${count.toLocaleString('pt-BR')}`);
    console.log(`Total: ${formatMb(totalBytes)} MB`);
  } catch (error) {
    console.error(formatS3Error(error, bucket));
    process.exit(1);
  }
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  main();
}
