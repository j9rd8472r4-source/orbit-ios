# Built IPA evidence

All five Actions entries were verified to exist, be unexpired when checked, and match their release commits. The local unsigned inner IPAs all passed ZIP CRC validation and had an ARM64 Mach-O executable, bundle ID `app.signal.noutube`, the expected version/build, and minimum OS `16.4`. The SHA-256 values were recomputed on Windows while preparing this handover. Actions artifacts are outer ZIPs and have separate GitHub archive digests.

| Version/build | Local inner IPA | SHA-256 of inner IPA |
| --- | --- | --- |
| 4.0/400 | [Signal-4.0.ipa](../../../../builds/SIGNALbuilds/Signal-4.0.ipa) | `9d4ce75f12174f57cf07aaf21e007a880d75caa0829b29301a54d76a12fec485` |
| 4.1/401 | [Signal-4.1.ipa](../../../../builds/SIGNALbuilds/Signal-4.1-ipa/Signal-4.1.ipa) | `67df2fbe954f3a0ec2a8034c3fdd2c32e4a457feb0f9085e8b9b7646161a71cf` |
| 4.2/402 | [Signal-4.2.ipa](../../../../builds/SIGNALbuilds/Signal-4.2.ipa) | `a10630bc50817c04d59286b174b19516e0d7798f786a7104d224e95dd51caa41` |
| 4.3/403 | [Signal-4.3.ipa](../../../../builds/SIGNALbuilds/Signal-4.3.ipa) | `4b27e1ededf08d9073a5f4f8e61302738c628d8ee4201e50e887268c4606fe53` |
| 4.4/404 | [Signal-4.4.ipa](../../../../builds/SIGNALbuilds/Signal-4.4-ipa/Signal-4.4.ipa) | `3fd251064ba04434ea96d906ddf938403413eb19c2adac5036344a8585f448a8` |

The 4.4 GitHub artifact ZIP digest is `d737c55f7e4fe25a72fae7cfd53e1db2493bec2caf7499917667c4c579df1866`. See [release history](../02_DEVELOPMENT_HISTORY.md) for the run, commit and download link for every version.
