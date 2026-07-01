# aws-s3-files

Utilitários Node.js para trabalhar com arquivos no Amazon S3.

## Pré-requisitos

- Node.js 18+
- Credenciais AWS configuradas (variáveis `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, profile em `~/.aws/credentials` ou IAM role)
- Região AWS via `AWS_REGION` ou `AWS_DEFAULT_REGION` (padrão: `us-east-1` se não definida)
- Permissão IAM `s3:ListBucket` no bucket desejado

## Instalação

```bash
npm install
```

---

## tamanho-midias

Calcula o tamanho total em MB dos objetos em um prefixo S3, **somente** na storage class `STANDARD` (armazenamento padrão). Objetos em `STANDARD_IA`, `GLACIER`, `DEEP_ARCHIVE` e outras classes são ignorados.

### Uso

```bash
npm run tamanho-midias -- meu-bucket pasta/subpasta/
npm run tamanho-midias -- s3://meu-bucket/pasta/subpasta/
npm run tamanho-midias -- 's3://meu-bucket/pasta com espaços/'
```

- **bucket**: nome do bucket ou URI `s3://`
- **prefix**: caminho dentro do bucket (opcional; omitir lista todo o bucket)

### Exemplo de saída

```
Bucket: arquivos-clientes
Prefix: Clientes Ativos/
Objetos STANDARD: 6.397
Total: 5.561,25 MB
```

O valor `5.561,25 MB` usa formatação pt-BR (ponto = milhar, vírgula = decimal) e equivale a **~5,43 GiB** ou **~5,56 GB** decimais.

### Erros comuns

| Situação | Mensagem |
|----------|----------|
| Sem argumentos | Exibe uso e encerra com código 1 |
| Bucket inexistente | `Bucket não encontrado: …` |
| Sem permissão | `Sem permissão s3:ListBucket em …` |

---

## Especificação: `tamanho-midias`

### Contexto

Utilitário CLI local para estimar custo e uso de armazenamento somando tamanhos de mídias em um prefixo S3, excluindo objetos que já migraram para outras storage classes.

### Objetivo

Dado um bucket e um prefixo (path), exibir:

- quantidade de objetos na storage class `STANDARD`
- tamanho total somado em MB

### Arquitetura

```mermaid
flowchart LR
  CLI[CLI_args] --> Parse[parseInput]
  Parse --> List[ListObjectsV2_paginado]
  List --> Filter[filtrar_STANDARD]
  Filter --> Sum[somar_Size_bytes]
  Sum --> Out[exibir_MB]
  AWS[(S3_Bucket)] --> List
```

**Stack:** Node.js + AWS SDK v3 (`@aws-sdk/client-s3`), com paginação nativa via `paginateListObjectsV2`.

### Entrada

Dois formatos equivalentes:

| Formato | Exemplo |
|---------|---------|
| bucket + prefix | `npm run tamanho-midias -- meu-bucket pasta/subpasta/` |
| URI S3 | `npm run tamanho-midias -- s3://meu-bucket/pasta/subpasta/` |

- Credenciais resolvidas pela cadeia padrão do SDK (env, profile, IAM role)
- Prefix vazio lista todo o bucket (comportamento normal do S3)
- Prefixos com espaços devem ser passados entre aspas

### Regra de filtro — armazenamento padrão

**Incluir** objeto quando `StorageClass` for:

- ausente na resposta (default AWS = `STANDARD`)
- explicitamente `STANDARD`

**Excluir** qualquer outra classe: `STANDARD_IA`, `ONEZONE_IA`, `GLACIER`, `DEEP_ARCHIVE`, `INTELLIGENT_TIERING`, etc.

**Ignorar** chaves que representam pastas (terminam em `/`).

Implementação em [`scripts/tamanho-midias.js`](scripts/tamanho-midias.js):

```javascript
function isStandardStorage(object) {
  return !object.StorageClass || object.StorageClass === 'STANDARD';
}
```

### Saída

| Campo | Descrição |
|-------|-----------|
| `Bucket` | Nome do bucket consultado |
| `Prefix` | Prefixo informado ou `(raiz)` |
| `Objetos STANDARD` | Contagem de objetos filtrados |
| `Total` | Soma em MB (MiB binário) |

- MB = `bytes / (1024 × 1024)`, 2 casas decimais, locale `pt-BR`
- Exit code `0` em sucesso, `1` em erro de argumentos, credenciais ou S3

### Estrutura do projeto

```
aws-s3-files/
├── package.json
├── .gitignore
├── README.md
└── scripts/
    └── tamanho-midias.js
```

### Componentes

| Função | Responsabilidade |
|--------|------------------|
| `parseArgs(argv)` | Extrai `bucket` e `prefix` de argumentos CLI ou URI `s3://` |
| `isStandardStorage(obj)` | Verifica se o objeto está na storage class padrão |
| `sumStandardBytes(s3, bucket, prefix)` | Pagina `ListObjectsV2` e acumula bytes filtrados |
| `main()` | Orquestra execução e imprime resultado |

### Tratamento de erros

| Situação | Comportamento |
|----------|---------------|
| Sem argumentos | Mensagem de uso + exit 1 |
| `NoSuchBucket` | `Bucket não encontrado: …` |
| `AccessDenied` | `Sem permissão s3:ListBucket em …` |
| Outros erros S3 | Mensagem original do SDK |

**Permissão IAM mínima:** `s3:ListBucket` no bucket (com condição de prefix, se aplicável).

### Fora de escopo

- Uploads multipart em andamento (não aparecem no list)
- Versões antigas de objetos (`ListObjectVersions`)
- Paralelismo / workers
- Saída JSON ou CSV
- Filtro por extensão de arquivo

### Abordagens consideradas

| Abordagem | Prós | Contras |
|-----------|------|---------|
| **Node + AWS SDK v3** (adotada) | Controle fino sobre `StorageClass`, paginação, fácil de estender | Dependência `@aws-sdk/client-s3` |
| Wrapper do AWS CLI | Sem código de paginação | Parsing frágil, exige `aws` instalado |
| S3 Inventory / Athena | Escala para bilhões de objetos | Overkill; requer setup prévio no bucket |
