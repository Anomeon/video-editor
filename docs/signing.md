# Signed commits

Every commit is signed with its author's key, so GitHub shows **Verified** and nobody can commit under someone else's name unnoticed.

## Check

```sh
git config user.email
git config commit.gpgsign      # true
git config gpg.format          # ssh
git config user.signingkey     # path to a public key
ssh-keygen -lf <public key>    # ED25519, or RSA of at least 3072 bits
gh api users/<login>/ssh_signing_keys --jq '.[].key'   # contains the same key
```

This page covers SSH keys. A GPG key that GitHub shows as Verified is fine too.

## Set up

1. Create a key: `ssh-keygen -t ed25519 -f ~/.ssh/github_signing -C "commit signing"`.
2. Turn signing on for this repository:

   ```sh
   git config gpg.format ssh
   git config user.signingkey ~/.ssh/github_signing.pub
   git config commit.gpgsign true
   ```

3. Open <https://github.com/settings/ssh/new>, choose **Key type: Signing Key** and paste the contents of `~/.ssh/github_signing.pub`. A key added only for authentication does not count.
4. Make sure the email from `git config user.email` is verified in <https://github.com/settings/emails> of the same account.

Never share or commit the private key, the file without `.pub`.

## After the first push

The commit must show **Verified**:

```sh
gh api repos/Anomeon/video-editor/commits/<branch> --jq .commit.verification
```

`unknown_key` means the key is not added as a signing key. `unverified_email` means the email is not verified in that account.
