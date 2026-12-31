## Update 2026-12-30 (Spam Guard: trusted contacts with a space around their name)

Branch: `fix/spam-contact-name-spaces`. No migration.

### Spam Guard

- Fixed: a trusted contact whose name starts or ends with a space was not recognised in a channel, so blocks that let known people through stopped them too. The app stores a contact's name without those spaces, while a chat message keeps them. A name on **Never-trusted names** stays untrusted with spaces around it as well.
