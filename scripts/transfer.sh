#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'unlink "$work/key"' EXIT
printf '%s\n' "${DEPLOY_KEY:?Missing deploy key}" > "$work/key"
unset DEPLOY_KEY
export GIT_SSH_COMMAND="ssh -i $work/key -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$PWD/scripts/github_known_hosts"
repo="$work/release"
git clone --depth 1 --branch main git@github.com:pusher6255/channelcut-releases.git "$repo"
git -C "$repo" push --dry-run origin HEAD:main
if [[ $1 == check ]]; then exit 0; fi
[[ $1 == publish ]]
cp blocker.xpi signed/updates.json "$repo/"
cd "$repo"
git add -- blocker.xpi updates.json
git -c user.name='ChannelCut Release' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "Publish $GITHUB_REF_NAME"
git push origin HEAD:main
