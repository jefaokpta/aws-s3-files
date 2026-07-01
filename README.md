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

## tamanho-midias

Calcula o tamanho total em MB dos objetos em um prefixo S3, **somente** na storage class `STANDARD` (armazenamento padrão). Objetos em `STANDARD_IA`, `GLACIER`, `DEEP_ARCHIVE` e outras classes são ignorados.

### Uso

```bash
npm run tamanho-midias -- meu-bucket pasta/subpasta/
npm run tamanho-midias -- s3://meu-bucket/pasta/subpasta/
```

- **bucket**: nome do bucket ou URI `s3://`
- **prefix**: caminho dentro do bucket (opcional; omitir lista todo o bucket)

### Exemplo de saída

```
Bucket: meu-bucket
Prefix: pasta/subpasta/
Objetos STANDARD: 1.234
Total: 512,34 MB
```

### Comportamento

- Lista objetos recursivamente a partir do prefixo informado
- Ignora chaves que representam "pastas" (terminam em `/`)
- Considera `STANDARD` quando `StorageClass` está ausente ou é explicitamente `STANDARD`
- MB calculado como MiB binário: `bytes / (1024 × 1024)`, formatado com 2 casas decimais

### Erros comuns

| Situação | Mensagem |
|----------|----------|
| Sem argumentos | Exibe uso e encerra com código 1 |
| Bucket inexistente | `Bucket não encontrado: …` |
| Sem permissão | `Sem permissão s3:ListBucket em …` |
