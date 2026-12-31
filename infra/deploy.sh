#!/usr/bin/env bash
# Builds the images, runs the migrations, then updates the services.
#   infra/deploy.sh staging 1.0.0
# Needs: docker, aws (signed in), terraform >= 1.11. The first time: see docs/DEPLOYMENT.md.
set -euo pipefail
ENV=$1; TAG=$2
ROOT=$(cd "$(dirname "$0")/.." && pwd); cd "$ROOT"
tf() { terraform -chdir="$ROOT/infra/terraform" "$@"; }
out() { tf output -raw "$1"; }

tf init -reconfigure -backend-config="envs/$ENV.backend.hcl"
# Repositories and the tools task come first: the images need them, the migration must precede the services.
tf apply -var-file="envs/$ENV.tfvars" -var "image_tag=$TAG" -target=aws_ecr_repository.r
API=$(tf output -json repositories | sed -E 's/.*"api":"([^"]+)".*/\1/'); BASE=${API%/api}
REGION=$(echo "$BASE" | cut -d. -f4)
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${BASE%%/*}"
docker build --platform linux/amd64 -f apps/api/Dockerfile --target runtime -t "$BASE/api:$TAG" .
docker build --platform linux/amd64 -f apps/api/Dockerfile --target tools -t "$BASE/tools:$TAG" .
docker build --platform linux/amd64 -f apps/web/Dockerfile -t "$BASE/web:$TAG" .
for i in api tools web; do docker push "$BASE/$i:$TAG"; done

tf apply -var-file="envs/$ENV.tfvars" -var "image_tag=$TAG" \
  -target=aws_ecs_task_definition.tools -target=aws_ecs_cluster.main -target=aws_iam_role_policy.execution \
  -target=aws_iam_role_policy_attachment.execution -target=aws_secretsmanager_secret_version.database_url \
  -target=aws_secretsmanager_secret_version.admin -target=aws_vpc_security_group_ingress_rule.db \
  -target=aws_vpc_security_group_egress_rule.app -target=aws_route_table_association.app -target=aws_route_table_association.public
TASK=$(aws ecs run-task --region "$REGION" --cluster "$(out cluster)" --task-definition "$(out tools_task)" --launch-type FARGATE \
  --network-configuration "$(out tools_network)" --query 'tasks[0].taskArn' --output text)
echo "Migrating ($TASK)"
aws ecs wait tasks-stopped --region "$REGION" --cluster "$(out cluster)" --tasks "$TASK"
CODE=$(aws ecs describe-tasks --region "$REGION" --cluster "$(out cluster)" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text)
[ "$CODE" = 0 ] || { echo "Migration failed (exit code $CODE): see the CloudWatch log group /ppl-$ENV/tools"; exit 1; }

tf apply -var-file="envs/$ENV.tfvars" -var "image_tag=$TAG"
aws ecs wait services-stable --region "$REGION" --cluster "$(out cluster)" --services api web
echo "Released $TAG to $(out url)"
