import { defineBackend } from '@aws-amplify/backend';
import { Policy, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { ALL_GROUPS } from '../shared/catalog';
import { auth } from './auth/resource';
import { postConfirmation } from './auth/post-confirmation/resource';
import { data } from './data/resource';
import { issueApi, slaSweeper } from './functions/issue-api/resource';
import { storage } from './storage/resource';

const backend = defineBackend({
  auth,
  postConfirmation,
  data,
  storage,
  issueApi,
  slaSweeper,
});

// ── Evidence access for Cognito GROUP roles ─────────────────────────────────
// Every user belongs to a group (new sign-ups join STUDENT), and the identity pool hands
// out the group's IAM role, not the default authenticated role. Storage rules written for
// "authenticated" therefore never reach real users. Grant each group role the same
// least-privilege access: write only into your own identity folder, read evidence.
// The Policy lives in the storage stack (it already depends on auth) to avoid a cycle.
const bucketArn = backend.storage.resources.bucket.bucketArn;
new Policy(backend.storage.stack, 'GroupRoleEvidenceAccess', {
  roles: ALL_GROUPS.map((g) => backend.auth.resources.groups[g].role),
  statements: [
    new PolicyStatement({
      actions: ['s3:PutObject', 's3:DeleteObject'],
      // Literal IAM policy variable, resolved per caller by IAM (not a JS template).
      resources: [`${bucketArn}/reports/` + '${cognito-identity.amazonaws.com:sub}/*'],
    }),
    new PolicyStatement({
      actions: ['s3:GetObject'],
      resources: [`${bucketArn}/reports/*`, `${bucketArn}/repairs/*`],
    }),
  ],
});

// ── Private evidence bucket: clean up abandoned multipart uploads (avoids silent storage cost) ──
backend.storage.resources.cfnResources.cfnBucket.lifecycleConfiguration = {
  rules: [{ id: 'abort-incomplete-uploads', status: 'Enabled', abortIncompleteMultipartUpload: { daysAfterInitiation: 1 } }],
};

// ── Password policy for campus users ────────────────────────────────────────
backend.auth.resources.cfnResources.cfnUserPool.policies = {
  passwordPolicy: {
    minimumLength: 8,
    requireLowercase: true,
    requireNumbers: true,
    requireSymbols: false,
    requireUppercase: false,
    temporaryPasswordValidityDays: 7,
  },
};
