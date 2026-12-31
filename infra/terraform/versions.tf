terraform {
  required_version = ">= 1.11" # write-only arguments: passwords never reach the state
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "s3" {
    encrypt      = true
    use_lockfile = true # bucket, key and region come from envs/<env>.backend.hcl
  }
}
provider "aws" {
  region = var.region
  default_tags { tags = { Project = "ppl", Environment = var.environment, ManagedBy = "terraform" } }
}
data "aws_caller_identity" "me" {}
data "aws_availability_zones" "all" {
  state = "available"
  filter {
    name   = "opt-in-status"
    values = ["opt-in-not-required"]
  }
}
locals {
  name    = "ppl-${var.environment}"
  account = data.aws_caller_identity.me.account_id
  azs     = slice(data.aws_availability_zones.all.names, 0, 2)
  bucket  = "${local.name}-documents-${local.account}"
}
