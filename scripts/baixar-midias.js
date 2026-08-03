import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createWriteStream} from 'node:fs';
import {mkdir, rename, stat, unlink} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {GetObjectCommand, paginateListObjectsV2, S3Client} from '@aws-sdk/client-s3';
import {isStandardStorage, parseArgs} from './tamanho-midias.js';

const DOWNLOAD_CONCURRENCY = 10;

export function folderNameFromPrefix(prefix) {
    if (!prefix) return null;

    const parts = prefix.split('/').filter(Boolean);

    if (parts.length === 0) return null;

    return parts[parts.length - 1];
}

export async function listStandardObjects(s3, bucket, prefix) {
    const objects = [];

    for await (const page of paginateListObjectsV2(
        {client: s3},
        {Bucket: bucket, Prefix: prefix || undefined},
    )) {
        for (const object of page.Contents ?? []) {
            if (object.Key?.endsWith('/')) {
                continue;
            }

            if (!isStandardStorage(object)) {
                continue;
            }

            objects.push(object);
        }
    }

    return objects;
}

export async function downloadOne(s3, bucket, key, size, destDir) {
    const fileName = path.basename(key);
    const finalPath = path.join(destDir, fileName);
    const partPath = `${finalPath}.part`;

    try {
        const stats = await stat(finalPath);

        if (size !== undefined && stats.size === size) {
            return 'skipped';
        }
    } catch {
        // arquivo não existe localmente, prossegue com o download
    }

    try {
        const response = await s3.send(
            new GetObjectCommand({Bucket: bucket, Key: key}),
        );
        const writeStream = createWriteStream(partPath);
        await pipeline(response.Body, writeStream);
        await rename(partPath, finalPath);
        return 'downloaded';
    } catch (error) {
        await unlink(partPath).catch(() => {
        });
        throw error;
    }
}

export async function runPool(items, limit, worker, onProgress) {
    const total = items.length;
    let cursor = 0;
    let done = 0;
    const results = {downloaded: 0, skipped: 0, failed: 0};
    const errors = [];

    async function workerLoop() {
        while (cursor < total) {
            const item = items[cursor];
            cursor += 1;

            try {
                const result = await worker(item);

                if (result === 'skipped') {
                    results.skipped += 1;
                } else {
                    results.downloaded += 1;
                }
            } catch (error) {
                results.failed += 1;
                errors.push({key: item.Key, error});
            }

            done += 1;

            if (onProgress) {
                onProgress(done, total);
            }
        }
    }

    const concurrency = Math.min(limit, total);
    await Promise.all(
        Array.from({length: concurrency}, () => workerLoop()),
    );

    return {results, errors};
}

function printUsage() {
    console.error('Uso: npm run baixar-midias -- <bucket> <prefix>');
    console.error('     npm run baixar-midias -- s3://<bucket>/<prefix>');
    console.error('Prefixo é obrigatório (não há "fim do path" na raiz do bucket).');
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

async function main() {
    const parsed = parseArgs(process.argv);

    if (!parsed?.bucket) {
        printUsage();
        process.exit(1);
    }

    const {bucket, prefix} = parsed;

    if (!prefix || !prefix.trim()) {
        console.error('Prefixo obrigatório. Informe um prefixo para baixar-midias.');
        printUsage();
        process.exit(1);
    }

    const folder = folderNameFromPrefix(prefix);

    if (!folder) {
        console.error('Não foi possível determinar o nome da pasta a partir do prefixo.');
        process.exit(1);
    }

    const destDir = path.join(process.cwd(), 'downloads', folder);
    await mkdir(destDir, {recursive: true});

    const region =
        process.env.AWS_REGION ||
        process.env.AWS_DEFAULT_REGION ||
        'us-east-1';
    const s3 = new S3Client({region});

    try {
        const objects = await listStandardObjects(s3, bucket, prefix);
        const total = objects.length;

        console.log(`Bucket: ${bucket}`);
        console.log(`Prefix: ${prefix}`);
        console.log(`Destino: ${destDir}`);
        console.log(`Objetos STANDARD: ${total.toLocaleString('pt-BR')}`);

        if (total === 0) {
            console.log('Nada para baixar.');
            return;
        }

        const {results, errors} = await runPool(
            objects,
            DOWNLOAD_CONCURRENCY,
            (object) => downloadOne(s3, bucket, object.Key, object.Size, destDir),
            (done, totalObjects) => {
                if (done % 50 === 0 || done === totalObjects) {
                    console.log(`Progresso: ${done.toLocaleString('pt-BR')}/${totalObjects.toLocaleString('pt-BR')}`);
                }
            },
        );

        console.log(`Baixados: ${results.downloaded.toLocaleString('pt-BR')}`);
        console.log(`Pulados (já existiam): ${results.skipped.toLocaleString('pt-BR')}`);
        console.log(`Falhados: ${results.failed.toLocaleString('pt-BR')}`);

        for (const {key, error} of errors) {
            console.error(`falha: ${key} -> ${error.message || String(error)}`);
        }

        if (results.failed > 0) {
            process.exitCode = 1;
        }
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