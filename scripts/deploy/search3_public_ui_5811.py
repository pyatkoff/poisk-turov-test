"""Install only the pinned UI files from Search3 #5811 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5807 as predecessor
from search3_public_ui_5807 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = '5ceb6aa7dd7fc07d203152115db3f9fc64a9b5cf'
TREE = '797491a36eb5fb4d84ee7b605a444b7ce97d8199'
RELEASE = '532df7bacf195605918091ceb9509f8399ee6d8d'
BASE = 'f22c99f1a7227c304bf98403b6c19fb8ecdbc3a7'
BUILD = 53131265337
BROWSER = 53131265234
ARTIFACT = 18399005582
ARCHIVE = '96a3ff0a179bb3024fd9707d76bf2287ef080aafa2f2a17e397a37b17229b086'
TAR_SHA256 = 'e4085250ee2ac1bcfd435641509dba811f3965493c4f4c17a397e189345969a1'
PREDECESSOR_RUN = 53081339420
OFFER = 'public-search3-ui-5811-v1'
INVERSE = 'public-search3-ui-5811-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5811'
UNDO_COMMAND = '/rollback-search3-ui-5811'
JOB = 'search3-ui-5811-public-install'
CONTRACT_JOB = 'search3-ui-5811-public-contracts'


PREDECESSOR_CONTROL = '4a7f04f5d5e7c021877458f0ba26d7b0763327b3'
CONTROL_PARENT = '4a7f04f5d5e7c021877458f0ba26d7b0763327b3'
UI_BASE = '44f24167878bdff81856ca42ca12c7e5fcca8aca'
FAILED_CONTROL = 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567'
FAILED_RUN = 52636268499
FAILED_JOB = 162886674923
FAILED_RECEIPT = 18194055930
FAILED_ZIP = '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed'
FAILED_COMMENT = 8203256314
FAILED_TREE = 'c51d2b1e91e1712907fe753b3f924587bc977544'
FAILED_SOURCE = '4bb3a1cd2a610cd8e75abf65fc93e2f93fba4c06'
FAILED_BUILD = 52631913283
FAILED_BROWSER = 52631913136
FAILED_ARTIFACT = 18192231105
FAILED_ARCHIVE = 'd955fa27e1de37ade0307cfeb6ddbdbe942ee4bd646abff15eefd536563c1252'
FAILED_TAR = 'a742a648bdd22af029ed711d351474eef66b83ce167d417131cd3f49d39bd878'
FAILED_CONFIG = '4879c589eea56eed197e645f192a65fc77bb6d1b26da3bc6857c5337969b12f1'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Switch in pinned order and undo in reverse. Keep the entire installed graph pinned.
# Preserve installed thumbnails and the index. Dependencies switch before their consumers.
# Add thumbnails before their index. Keep earlier tabs' renderers in place.
# Install the PHP entry last so all its dependencies are available.
NEW = (
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-64.webp',
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-128.webp',
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-384.webp',
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-768.webp',
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-64.webp',
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-128.webp',
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-384.webp',
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-768.webp',
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-64.webp',
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-128.webp',
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-384.webp',
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-768.webp',
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-64.webp',
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-128.webp',
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-384.webp',
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-768.webp',
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-64.webp',
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-128.webp',
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-384.webp',
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-768.webp',
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-64.webp',
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-128.webp',
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-384.webp',
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-768.webp',
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-64.webp',
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-128.webp',
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-384.webp',
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-768.webp',
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-64.webp',
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-128.webp',
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-384.webp',
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-768.webp',
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-64.webp',
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-128.webp',
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-384.webp',
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-768.webp',
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-64.webp',
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-128.webp',
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-384.webp',
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-768.webp',
    'visual-search/hotel-84315827910905b4fb39095e240b0611-64.webp',
    'visual-search/hotel-84315827910905b4fb39095e240b0611-128.webp',
    'visual-search/hotel-84315827910905b4fb39095e240b0611-384.webp',
    'visual-search/hotel-84315827910905b4fb39095e240b0611-768.webp',
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-64.webp',
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-128.webp',
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-384.webp',
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-768.webp',
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-64.webp',
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-128.webp',
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-384.webp',
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-768.webp',
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-64.webp',
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-128.webp',
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-384.webp',
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-768.webp',
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-64.webp',
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-128.webp',
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-384.webp',
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-768.webp',
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-64.webp',
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-128.webp',
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-384.webp',
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-768.webp',
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-64.webp',
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-128.webp',
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-384.webp',
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-768.webp',
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-64.webp',
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-128.webp',
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-384.webp',
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-768.webp',
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-64.webp',
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-128.webp',
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-384.webp',
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-768.webp',
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-64.webp',
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-128.webp',
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-384.webp',
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-768.webp',
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-64.webp',
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-128.webp',
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-384.webp',
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-768.webp',
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-64.webp',
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-128.webp',
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-384.webp',
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-768.webp',
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-64.webp',
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-128.webp',
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-384.webp',
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-768.webp',
    'visual-search/hotel-e1f542de78a293d28a38273882715194-64.webp',
    'visual-search/hotel-e1f542de78a293d28a38273882715194-128.webp',
    'visual-search/hotel-e1f542de78a293d28a38273882715194-384.webp',
    'visual-search/hotel-e1f542de78a293d28a38273882715194-768.webp',
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-64.webp',
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-128.webp',
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-384.webp',
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-768.webp',
    'visual-search/hotel-f55b13c928903df9645352060809ff92-64.webp',
    'visual-search/hotel-f55b13c928903df9645352060809ff92-128.webp',
    'visual-search/hotel-f55b13c928903df9645352060809ff92-384.webp',
    'visual-search/hotel-f55b13c928903df9645352060809ff92-768.webp',
    'visual-search/hotel-covers-d901e14b9bf5.json',
    'visual-search/assets/inter-first-ru-v1.woff2',
)
LIVE = (
    'search3-local-db-provider-v1.js',
    'visual-search/entry-app-v1.js',
    'visual-search/entry-bootstrap-v1.js',
    'visual-search/entry-styles-v1.css',
    'visual-search/public-app-v1.js',
    'visual-search/public-bootstrap-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/public-profiles-v1.js',
    'visual-search/result-styles-v2.js',
)
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
AFTER = {
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-64.webp': asset(786,
        'cfd98f536be69cbe4dbbd27d78e8c0f65ebd2dc4d5aa2f6771f824549253c966'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-128.webp': asset(2126,
        '9ae48f21dff69efeb8887c4be73521bc4e6beca14861daabf0d0e5fee622763f'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-384.webp': asset(9796,
        '585493d89a1c6ba79eddfc044f7f7420404f1ffcc7a8e58ded9dbc86f5ffe3ec'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-768.webp': asset(30756,
        '54eba99033925e35eb15d620859dfd741e3dee724f7fd483317a2d726ce7397b'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-64.webp': asset(852,
        '57fa5bac1d71d471ff706471b759ee511f7752051310d507cdc45818ee7d1066'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-128.webp': asset(2436,
        '9de2bea1bc47e6f2d0507fdd2207c01a8eb6bcc0cf83940daaae78ab1072b7d4'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-384.webp': asset(11498,
        '89c485a85324461fcfc4e74884555ffd773d4d1d358c8b605dc716e52d0502a5'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-768.webp': asset(29958,
        'efd6c20ecab1c5cfa88e3cccf45da7c7c8bd208e236215553606004d1142be98'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-64.webp': asset(874,
        '3458b1b73a7364b899f5aafd73e18b0711568294c3dd12c38d050def9663e5f5'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-128.webp': asset(3032,
        '9f5dd65f45d0048d4b4e78d393159166101eabca5192699d2df0d5423705adcc'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-384.webp': asset(20494,
        'ecb7a8e4dc67574dda7d64ddf518b75fddff07ec9d49e80b78c35cc5e0c20e6b'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-768.webp': asset(77426,
        '47ea8ee2b6549e24c898874737a8fb2820a2852fe164c654f82b68bec66aefad'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-64.webp': asset(846,
        '82ac80635bcb92a5cd385786bccf16a890a43a9772c98a58ef66468ed3b2d0bf'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-128.webp': asset(2098,
        '8f67704c6a7ccd5f24a03c00d68d569e165249706d6b8c99a2237853a5c36467'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-384.webp': asset(9644,
        '7d03e21cf28bb63f3a534152090b6f4c36b1115a1c432782a1f6f626de8589cf'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-768.webp': asset(28514,
        'd5cf55cd1c000fecc51bf051714cb326a36514b27116d881a96d6f493fc3234b'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-64.webp': asset(1390,
        '3be723583f9b0f5786deee675aa2a456914c5503be6972156a22855dc3b7dd3b'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-128.webp': asset(4330,
        '6c42cb990e65242dd221270a7359d17035768d1d14b01782c56292b61a3ee517'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-384.webp': asset(19270,
        '8504e34f5921d1eac9ffc12aa8eb2b6e435f1efb9195e8c6b08ebbd93e7ab53c'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-768.webp': asset(54130,
        '5a49ad402688c86f54585f8a1cfa818e579f61d819f1ff7204ac690cd907e190'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-64.webp': asset(1128,
        '0c1c26a836c26cfc30932bc8e6c56b4148f099a5eea7864c70edf86b86e69029'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-128.webp': asset(3442,
        'abbd59f5e9559d884b5c330e8b59a161126fc1e1fe5c64e2ebff1dbb3d12fef1'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-384.webp': asset(19324,
        '6349fe1ab919e8ed637e87f14ca49d19e70b46e29f507b007b483471936c2d32'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-768.webp': asset(61584,
        '04a4adb9b481147904597a7a092cfadfd0b9c054c06a69df6e65a7a87f64596c'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-64.webp': asset(1112,
        '887851984c471f20c6e3eb6e8a88c1fd77127ad757cb4665cdbe2323dda1b293'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-128.webp': asset(3472,
        'cbecd25fc4dd461750868803831996bacdbbeec3eed2d2eafbd46788ebb31f78'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-384.webp': asset(19584,
        '2cc3f4040527137a80ba1460985b42e5bf1ceeefb4b0f0e06bd26013bcf1b5ae'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-768.webp': asset(56114,
        'fc262cd86a4f20729fc293f7c85dd9ba8e1fc10bf253c8bad5a5c2b80ee07923'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-64.webp': asset(830,
        '74b1497d28cf417ace23eb28d7ade6d721ed2c815247cec51ae1b1c7835abd39'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-128.webp': asset(2572,
        '2ef4afe3f5fee34e6b6422186d410bec6297b607e41457cb446d062e7faa24df'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-384.webp': asset(13466,
        '8dc4a0e7180d7b6f0755d9c00ffa200f7eed84dfb98e3e9f00831620027ed7f2'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-768.webp': asset(45496,
        '3555b9de840787fb6303a98ea980098c7179ad70ea0c4494a46a4cf8227a056b'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-64.webp': asset(964,
        '9dc3da495c70390c79745e1d2bef30f56f699c1dfdd5ccd5070d2a724c436cc1'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-128.webp': asset(2774,
        '72f394cee135e83229d3a0460084f4c6487f654f6d9d03e88edbdb7d3227923f'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-384.webp': asset(14996,
        '8849a1aba80de70f5279389501d15526b7f51277b53766b4a6c4bcaac126817e'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-768.webp': asset(45902,
        '33cde5b26680b0f2f9d8640a1ce71b8777b594abc1ba544230698d197c13fafa'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-64.webp': asset(956,
        '8316e4526cf84332b7b5c97ba821b82a9bef50abaf64ef5d60af2094adeee587'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-128.webp': asset(2730,
        'e11621b09841e66db30a2d83685aee14d933c0033a40e6e6a10013133c79ebfe'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-384.webp': asset(12166,
        'a78be38885a61b0e8fb04fea4a7ad7c1d7cd984f498de4dc151d05090adba4db'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-768.webp': asset(33760,
        '7c8913c94769d614233365324bcff68959ae06ad213f49d9421edd1c1fc053a6'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-64.webp': asset(1040,
        'caa7884fc8fd00d0970c959b409204aaa23b553139832ba976dd6deeba62a794'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-128.webp': asset(3122,
        '1ec2f6731b70577775ac921de99c15f2b373f0078c05995af44a989df481ff01'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-384.webp': asset(19940,
        '0791654c26e55a94e3a4b368c492d0e2483b3ce20a0edf2a088889440e54a595'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-768.webp': asset(70566,
        'afa178bbe39247824812965f12699cc98209fefe563ba85181a7f201b25e8728'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-64.webp': asset(1036,
        'a51f95570f7f34540565dd1e4461407ccd4e6e55d1847b1e7dd35df3401e6571'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-128.webp': asset(3530,
        '698d28d9ebc9c8beb28c6c659821ad8dfc92343ffa9732b2e4c6f71ac284e6b6'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-384.webp': asset(28478,
        '4c87da3da5c1b34deca6ad06c403b1fa551763e75603a65e7e883113df6ec04c'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-768.webp': asset(89614,
        'c7f421a37f38e85936cbd5a5a37ddd3370b82a6b2c46e8de0b1b5a306d02cedf'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-64.webp': asset(1418,
        '6a50cb4dc33ef63a46f4e96f4899b74d4f4e9dffe8825426b4d12d4cee24d028'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-128.webp': asset(4390,
        'ca38a501c64b3a92d9df4c6484c2d4d9d72d92b74bb30f72a80140a71b8e111e'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-384.webp': asset(44316,
        'c698ee51d92c26202571dbf38dca583a61f6ae08c50c3d777e4cbcea74e7226e'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-768.webp': asset(148476,
        '97fb4e1a621bc8c2142a829563c226b8c67537ac90c83ad8c08458561120475b'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-64.webp': asset(1154,
        'b6dd54dd9e90c6736f736161f3f27f3f5de7deceb70bdf41b3eb5fadc00a1ed8'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-128.webp': asset(3614,
        '3e03fa6e604719cadd185827cce80468a8c60c63b288737dde6b6b2a9ee5353c'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-384.webp': asset(18694,
        '2d0dafc48959758e06e8ebdb68778756eeb17947dd30d00a7b5bb2e6f92e72e9'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-768.webp': asset(53168,
        'e6975e9a645a2e989be3f32c9e024f77000791426efe068922d2bcf9b7708f92'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-64.webp': asset(1080,
        'd0304a151a94606a0b5e3f9d5670841fec798199e961294133a34aac4de55198'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-128.webp': asset(3142,
        '4817d5b36516cf6019a1ae7061d3ae56037b165afcf9a557d9c5fc370f20d236'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-384.webp': asset(16844,
        '1df82ca944bda4bbb9506dadfc3f7d17abba0f7d77e04d03156e4e7688c7e07e'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-768.webp': asset(58738,
        '3fd439d9deaae802b56f58da86b0173c7cdcdd1a540d883e541e602a71023081'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-64.webp': asset(1960,
        '11ae3edac26330fdb3d4c510d14af360968566491ce3efcc3896bde8489872b4'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-128.webp': asset(6562,
        '9d001aaee8176d3cbc7897abd49f975c1bb63ec3ba3150953effc16eb12b0c4c'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-384.webp': asset(39214,
        '14e059ba56f778ee6973e0fb239de9344ac961e2ed62d21cc48c07a4326d7e0a'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-768.webp': asset(123288,
        'd996b48d9f1b0905cc60a4de21c0737f60b494261f494bed988447ffe724a651'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-64.webp': asset(606,
        'c0fc0b2b7eb93a425d2125903b3fb5d77480e62aaad48d87a6ce8da04e694024'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-128.webp': asset(1808,
        '99170b6f331bbe6013aad2b6037fe244ce692a9101ee7072c395866b08428bb1'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-384.webp': asset(11806,
        '7275d6f06acd43436e6186f84dc5a6a7aac5a76e12c8b2a8cd2377cc1c015cc4'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-768.webp': asset(38458,
        '15bce79315e8b7a2ec9811d6d6318f3ed32d70e894d699557d7b07f2d7a9b611'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-64.webp': asset(916,
        '632b415f625733d6a7837bdd5b4eec14700d5a23d5449a631e27d417c79c51b5'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-128.webp': asset(2832,
        'c49d63524162a36d25700354f0ca68b8bd917eace142a583a853773d48859d2a'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-384.webp': asset(14422,
        '1f02e5a361a8feb45d0dd1f075212e33c41e1b56dc83bfed859d25659fdd828d'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-768.webp': asset(45508,
        '9c45a3b5e2a553407aec89c40f142120ee803fc5578d1f7a386d8521cfcc5134'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-64.webp': asset(788,
        'bd3dd302081ea592f643c69e689a0923268b72509938f462d322aaf7a2b4174b'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-128.webp': asset(2306,
        '08cb6d01b3c04f847df06a67ba4191150d0f2e47c9db0ea972c7eaf05b599369'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-384.webp': asset(10646,
        '832e22abb94e0b8ae1a91eaed8930eed8549a25df3b8904dfb128fa89ff5035c'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-768.webp': asset(32218,
        '4402baef3f7ed0ce5e55210c7d78ed0cb1f982c3d14604f9b6cbf61b0217117f'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-64.webp': asset(1208,
        'bfc6721c837d61daabbfccddee39b24e14ed5efc0159efc3aca348d3fa4073bb'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-128.webp': asset(3608,
        'cc82224ef06eb4fb3448f1b425a14c696810d3cc838291292cc444630dc74eca'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-384.webp': asset(21404,
        '411c93956c375b0170e7fb8b194423f5a3a0fdf5d108c5c1e1e86f3a219899e4'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-768.webp': asset(75174,
        'd16175ae34835baafe548d12edffd002beba22fac60f02093bb4c86273e74332'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-64.webp': asset(1296,
        '64b8221de37afe21b65f04e3d31844064fe12e1dca0fc9ff157ef09c8851df71'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-128.webp': asset(4584,
        '285050c1cb13077b5aa6828d0ffe7b13257efbde9802c20fc43b20b81c4ad4cd'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-384.webp': asset(26604,
        '48539c257914446b6e715a5cc6f6c146d2366deba819fef999ec2024c86067e8'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-768.webp': asset(48870,
        '766e706a0061cf4143ba15895f8fc8af503f5c506596f77921d00b0ce39a96da'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-64.webp': asset(1318,
        '7f9b29a2c1c2965291007a080fb1acb0f620820c0a98bb2e1deb538b8915758e'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-128.webp': asset(4064,
        '82429257af5268354a9d1706514f22ba61f58a7a6871cfdc51dca6f6e9fa0881'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-384.webp': asset(20684,
        'efb7c243be788a808f4151225111096e0ed030e3e0de00a576ea21f6735ce9f7'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-768.webp': asset(64032,
        '0dde7bcd21bcdf2a4f8172337e0dcc3dfd3a22988f7abf3660bb98e9b3532e5b'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-64.webp': asset(956,
        '68da999000c0330df83581ae33ecad20feac040c5d6a7d51ea943412d0f95c75'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-128.webp': asset(2604,
        '50c9c3c79554694826efeb50dae8f2c50c26d05eb9c4507f0369dc3ee2fc1f3e'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-384.webp': asset(12808,
        '21f7c692510e608b2c270b47b2cb9fd11695b61996c6638e028724a097c27138'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-768.webp': asset(37922,
        '767ef3aee646b9b51cf4bc8395d74d5dbb6794664a0d44070ff82a12b54db0ed'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-64.webp': asset(1344,
        '032c854910eec6536c9b250e61f787c49fe3c3f0603134818f2cc04778c82047'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-128.webp': asset(4314,
        'df9b33f50da3cdac7fa86ba9901dad187694ac7333aafb13dbe473d2b11f5560'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-384.webp': asset(26376,
        '528944a140cafdfaf838c62e7af893271b6c28b88b5502ed6ee4eda057e0d7ea'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-768.webp': asset(95066,
        '93601dc045cd934604d993ff03cc7bf9283a97f48adccb2ebecc2f4884e6da0a'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-64.webp': asset(1208,
        '401fd102fb62915e7c7be447ace3d6253c09eef95768a1c8474d802a1d693657'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-128.webp': asset(3364,
        '5eba5d33e45c4a9685eda11841cfa81f5193115899183dee544f531bced41637'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-384.webp': asset(18126,
        '6110fb94889f24ca065a72daa2b0db1b127c9c8b3f439548d4bb7472be1a4217'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-768.webp': asset(31494,
        'd289aef86803b8ccb6dfeeda878229f25d06b3f7e2d959008fb4fbff0b28e476'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-64.webp': asset(708,
        '4525e5ed5a817f4763332ae5ec56634a8d7771c63d95b7b8d9a91f1bca6fc2d0'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-128.webp': asset(1902,
        'fff635b454af2e8c5dc08fe91fabb3861c44e96d3022439ac72381c8b6ca4e28'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-384.webp': asset(9562,
        '13b3259c7f094a0372bd1266e856f2d8fd89d514f035a93676ab1c721e20589c'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-768.webp': asset(31194,
        '6970fac7a25549d597af87bc1214f8b6070d42b8f40d53b3eda6b45083d22de2'),
    'visual-search/hotel-covers-d901e14b9bf5.json': asset(38161,
        'd901e14b9bf5dcf42602e313297a985233bfbe2066b46192f2d2cd19db639296'),
    'visual-search/assets/inter-first-ru-v1.woff2': asset(10236,
        'b745f7abe7a09c067b8592d5f2d8b6cd560be60de6b74cdfb9a6da52f645445e'),
    'visual-search/home-form-v1.css': asset(59075,
        'df3a8e14a4ccb1f53194de23a6b4e62bb38cae2c52d450fa1262b9eb0f3291be'),
    'visual-search/public-bootstrap-v1.js': asset(11759,
        '76584f9bb5176baa63ea1fdbccdc265be1c704bae6a384abf731b8ad69fa4ddf'),
    'visual-search/entry-bootstrap-v1.js': asset(8985,
        'b86165c813b9386e270fdb6aa2d90c9432b53f989179fd1bfc15644f564a2a62'),
    'visual-search/app.js': asset(383663,
        'c47c87efc5d7a74e0f49837a7b130be7ebca6fdc83ec1d3ad93649935026c45f'),
    'visual-search/public-contact-v1.js': asset(551,
        'a293983d67b0a61835e0a4df2dae93d4253524cae2ac7523c9f5a6653751a685'),
    'visual-search/home-data-v1.js': asset(24076,
        'afb772cceaa10075e6cab783ac2d5d559d6a7b33fd9cb70ac35e9c4abbd3bc71'),
    'visual-search/home-form-v1.js': asset(86874,
        '9fdc861f2477a080e3b4153820c4bb0558773eb7e704e25a0a05410016e71b42'),
    'visual-search/public-app-v1.js': asset(274157,
        '8fbdf970657d3aa7a648ddc23c59d82c55e5e31656aa7a37deeec4db173f08f6'),
    'visual-search/entry-app-v1.js': asset(131345,
        '0bdfb71b2444b6a9ca7d725c847776355b3f53ad400af02fff4464a3ced3f1e8'),
    'visual-search/result-styles-v2.js': asset(83892,
        '6281976e2e500935fbef7ebd2debc6c3ed1b4bbac61177e2817d83764ce7729a'),
    'visual-search/entry-styles-v1.css': asset(70984,
        '968a1d3580116cb288ebc2a2af9c1230e19b0369593cc6a817a3b3357e3fc67f'),
    'visual-search/entry-v1.php': asset(67730,
        '9a002a441c23f7b07e3d794a0d725f56a25e43fbe0ba21932c6dbfbcf6b80772'),
}
EXPECTED = {
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-64.webp': (786, 'cfd98f536be69cbe4dbbd27d78e8c0f65ebd2dc4d5aa2f6771f824549253c966'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-128.webp': (2126, '9ae48f21dff69efeb8887c4be73521bc4e6beca14861daabf0d0e5fee622763f'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-384.webp': (9796, '585493d89a1c6ba79eddfc044f7f7420404f1ffcc7a8e58ded9dbc86f5ffe3ec'),
    'visual-search/hotel-08f1e0a21c1c85d3aa1b498d76c133bd-768.webp': (30756, '54eba99033925e35eb15d620859dfd741e3dee724f7fd483317a2d726ce7397b'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-64.webp': (852, '57fa5bac1d71d471ff706471b759ee511f7752051310d507cdc45818ee7d1066'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-128.webp': (2436, '9de2bea1bc47e6f2d0507fdd2207c01a8eb6bcc0cf83940daaae78ab1072b7d4'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-384.webp': (11498, '89c485a85324461fcfc4e74884555ffd773d4d1d358c8b605dc716e52d0502a5'),
    'visual-search/hotel-09f90a43d2c44e89f53e062033348b62-768.webp': (29958, 'efd6c20ecab1c5cfa88e3cccf45da7c7c8bd208e236215553606004d1142be98'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-64.webp': (874, '3458b1b73a7364b899f5aafd73e18b0711568294c3dd12c38d050def9663e5f5'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-128.webp': (3032, '9f5dd65f45d0048d4b4e78d393159166101eabca5192699d2df0d5423705adcc'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-384.webp': (20494, 'ecb7a8e4dc67574dda7d64ddf518b75fddff07ec9d49e80b78c35cc5e0c20e6b'),
    'visual-search/hotel-13f30e6ec6adbd86fcf38469989cfbd6-768.webp': (77426, '47ea8ee2b6549e24c898874737a8fb2820a2852fe164c654f82b68bec66aefad'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-64.webp': (846, '82ac80635bcb92a5cd385786bccf16a890a43a9772c98a58ef66468ed3b2d0bf'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-128.webp': (2098, '8f67704c6a7ccd5f24a03c00d68d569e165249706d6b8c99a2237853a5c36467'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-384.webp': (9644, '7d03e21cf28bb63f3a534152090b6f4c36b1115a1c432782a1f6f626de8589cf'),
    'visual-search/hotel-233ac1447f615bd291ed78f7e06e47b7-768.webp': (28514, 'd5cf55cd1c000fecc51bf051714cb326a36514b27116d881a96d6f493fc3234b'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-64.webp': (1390, '3be723583f9b0f5786deee675aa2a456914c5503be6972156a22855dc3b7dd3b'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-128.webp': (4330, '6c42cb990e65242dd221270a7359d17035768d1d14b01782c56292b61a3ee517'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-384.webp': (19270, '8504e34f5921d1eac9ffc12aa8eb2b6e435f1efb9195e8c6b08ebbd93e7ab53c'),
    'visual-search/hotel-2c216e4f629dada0cb880f75313c44f0-768.webp': (54130, '5a49ad402688c86f54585f8a1cfa818e579f61d819f1ff7204ac690cd907e190'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-64.webp': (1128, '0c1c26a836c26cfc30932bc8e6c56b4148f099a5eea7864c70edf86b86e69029'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-128.webp': (3442, 'abbd59f5e9559d884b5c330e8b59a161126fc1e1fe5c64e2ebff1dbb3d12fef1'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-384.webp': (19324, '6349fe1ab919e8ed637e87f14ca49d19e70b46e29f507b007b483471936c2d32'),
    'visual-search/hotel-5ba849cff6377dae2d1a7b3b5e3916d7-768.webp': (61584, '04a4adb9b481147904597a7a092cfadfd0b9c054c06a69df6e65a7a87f64596c'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-64.webp': (1112, '887851984c471f20c6e3eb6e8a88c1fd77127ad757cb4665cdbe2323dda1b293'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-128.webp': (3472, 'cbecd25fc4dd461750868803831996bacdbbeec3eed2d2eafbd46788ebb31f78'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-384.webp': (19584, '2cc3f4040527137a80ba1460985b42e5bf1ceeefb4b0f0e06bd26013bcf1b5ae'),
    'visual-search/hotel-6a3b526c4cc3600702a83042fceb6c87-768.webp': (56114, 'fc262cd86a4f20729fc293f7c85dd9ba8e1fc10bf253c8bad5a5c2b80ee07923'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-64.webp': (830, '74b1497d28cf417ace23eb28d7ade6d721ed2c815247cec51ae1b1c7835abd39'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-128.webp': (2572, '2ef4afe3f5fee34e6b6422186d410bec6297b607e41457cb446d062e7faa24df'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-384.webp': (13466, '8dc4a0e7180d7b6f0755d9c00ffa200f7eed84dfb98e3e9f00831620027ed7f2'),
    'visual-search/hotel-6cb492e59abf20c3b39ecf5415a91983-768.webp': (45496, '3555b9de840787fb6303a98ea980098c7179ad70ea0c4494a46a4cf8227a056b'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-64.webp': (964, '9dc3da495c70390c79745e1d2bef30f56f699c1dfdd5ccd5070d2a724c436cc1'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-128.webp': (2774, '72f394cee135e83229d3a0460084f4c6487f654f6d9d03e88edbdb7d3227923f'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-384.webp': (14996, '8849a1aba80de70f5279389501d15526b7f51277b53766b4a6c4bcaac126817e'),
    'visual-search/hotel-71f4fac0290179b08d2ecde1372d3699-768.webp': (45902, '33cde5b26680b0f2f9d8640a1ce71b8777b594abc1ba544230698d197c13fafa'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-64.webp': (956, '8316e4526cf84332b7b5c97ba821b82a9bef50abaf64ef5d60af2094adeee587'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-128.webp': (2730, 'e11621b09841e66db30a2d83685aee14d933c0033a40e6e6a10013133c79ebfe'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-384.webp': (12166, 'a78be38885a61b0e8fb04fea4a7ad7c1d7cd984f498de4dc151d05090adba4db'),
    'visual-search/hotel-740932448d59d1c834b6fca31fb52b65-768.webp': (33760, '7c8913c94769d614233365324bcff68959ae06ad213f49d9421edd1c1fc053a6'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-64.webp': (1040, 'caa7884fc8fd00d0970c959b409204aaa23b553139832ba976dd6deeba62a794'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-128.webp': (3122, '1ec2f6731b70577775ac921de99c15f2b373f0078c05995af44a989df481ff01'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-384.webp': (19940, '0791654c26e55a94e3a4b368c492d0e2483b3ce20a0edf2a088889440e54a595'),
    'visual-search/hotel-84315827910905b4fb39095e240b0611-768.webp': (70566, 'afa178bbe39247824812965f12699cc98209fefe563ba85181a7f201b25e8728'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-64.webp': (1036, 'a51f95570f7f34540565dd1e4461407ccd4e6e55d1847b1e7dd35df3401e6571'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-128.webp': (3530, '698d28d9ebc9c8beb28c6c659821ad8dfc92343ffa9732b2e4c6f71ac284e6b6'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-384.webp': (28478, '4c87da3da5c1b34deca6ad06c403b1fa551763e75603a65e7e883113df6ec04c'),
    'visual-search/hotel-85db5c2238e7c810910b41b64fe10690-768.webp': (89614, 'c7f421a37f38e85936cbd5a5a37ddd3370b82a6b2c46e8de0b1b5a306d02cedf'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-64.webp': (1418, '6a50cb4dc33ef63a46f4e96f4899b74d4f4e9dffe8825426b4d12d4cee24d028'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-128.webp': (4390, 'ca38a501c64b3a92d9df4c6484c2d4d9d72d92b74bb30f72a80140a71b8e111e'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-384.webp': (44316, 'c698ee51d92c26202571dbf38dca583a61f6ae08c50c3d777e4cbcea74e7226e'),
    'visual-search/hotel-8c06a3d4b4aa7b0e791954cff37fca47-768.webp': (148476, '97fb4e1a621bc8c2142a829563c226b8c67537ac90c83ad8c08458561120475b'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-64.webp': (1154, 'b6dd54dd9e90c6736f736161f3f27f3f5de7deceb70bdf41b3eb5fadc00a1ed8'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-128.webp': (3614, '3e03fa6e604719cadd185827cce80468a8c60c63b288737dde6b6b2a9ee5353c'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-384.webp': (18694, '2d0dafc48959758e06e8ebdb68778756eeb17947dd30d00a7b5bb2e6f92e72e9'),
    'visual-search/hotel-8c30e784064fbd4d2f93288c6fa5157d-768.webp': (53168, 'e6975e9a645a2e989be3f32c9e024f77000791426efe068922d2bcf9b7708f92'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-64.webp': (1080, 'd0304a151a94606a0b5e3f9d5670841fec798199e961294133a34aac4de55198'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-128.webp': (3142, '4817d5b36516cf6019a1ae7061d3ae56037b165afcf9a557d9c5fc370f20d236'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-384.webp': (16844, '1df82ca944bda4bbb9506dadfc3f7d17abba0f7d77e04d03156e4e7688c7e07e'),
    'visual-search/hotel-9172f959c07a1111c3fd0c7cca08fb91-768.webp': (58738, '3fd439d9deaae802b56f58da86b0173c7cdcdd1a540d883e541e602a71023081'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-64.webp': (1960, '11ae3edac26330fdb3d4c510d14af360968566491ce3efcc3896bde8489872b4'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-128.webp': (6562, '9d001aaee8176d3cbc7897abd49f975c1bb63ec3ba3150953effc16eb12b0c4c'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-384.webp': (39214, '14e059ba56f778ee6973e0fb239de9344ac961e2ed62d21cc48c07a4326d7e0a'),
    'visual-search/hotel-937726219f4c6031576f586f20c6f051-768.webp': (123288, 'd996b48d9f1b0905cc60a4de21c0737f60b494261f494bed988447ffe724a651'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-64.webp': (606, 'c0fc0b2b7eb93a425d2125903b3fb5d77480e62aaad48d87a6ce8da04e694024'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-128.webp': (1808, '99170b6f331bbe6013aad2b6037fe244ce692a9101ee7072c395866b08428bb1'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-384.webp': (11806, '7275d6f06acd43436e6186f84dc5a6a7aac5a76e12c8b2a8cd2377cc1c015cc4'),
    'visual-search/hotel-964c83cf603b4ee40da37829a79b898c-768.webp': (38458, '15bce79315e8b7a2ec9811d6d6318f3ed32d70e894d699557d7b07f2d7a9b611'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-64.webp': (916, '632b415f625733d6a7837bdd5b4eec14700d5a23d5449a631e27d417c79c51b5'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-128.webp': (2832, 'c49d63524162a36d25700354f0ca68b8bd917eace142a583a853773d48859d2a'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-384.webp': (14422, '1f02e5a361a8feb45d0dd1f075212e33c41e1b56dc83bfed859d25659fdd828d'),
    'visual-search/hotel-9a063d8b0217ce3b968b2ad50c9fee8c-768.webp': (45508, '9c45a3b5e2a553407aec89c40f142120ee803fc5578d1f7a386d8521cfcc5134'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-64.webp': (788, 'bd3dd302081ea592f643c69e689a0923268b72509938f462d322aaf7a2b4174b'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-128.webp': (2306, '08cb6d01b3c04f847df06a67ba4191150d0f2e47c9db0ea972c7eaf05b599369'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-384.webp': (10646, '832e22abb94e0b8ae1a91eaed8930eed8549a25df3b8904dfb128fa89ff5035c'),
    'visual-search/hotel-9a661b3076684357d0303ff78c01e37f-768.webp': (32218, '4402baef3f7ed0ce5e55210c7d78ed0cb1f982c3d14604f9b6cbf61b0217117f'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-64.webp': (1208, 'bfc6721c837d61daabbfccddee39b24e14ed5efc0159efc3aca348d3fa4073bb'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-128.webp': (3608, 'cc82224ef06eb4fb3448f1b425a14c696810d3cc838291292cc444630dc74eca'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-384.webp': (21404, '411c93956c375b0170e7fb8b194423f5a3a0fdf5d108c5c1e1e86f3a219899e4'),
    'visual-search/hotel-ae1d293f37456070f8432283bdfa474f-768.webp': (75174, 'd16175ae34835baafe548d12edffd002beba22fac60f02093bb4c86273e74332'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-64.webp': (1296, '64b8221de37afe21b65f04e3d31844064fe12e1dca0fc9ff157ef09c8851df71'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-128.webp': (4584, '285050c1cb13077b5aa6828d0ffe7b13257efbde9802c20fc43b20b81c4ad4cd'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-384.webp': (26604, '48539c257914446b6e715a5cc6f6c146d2366deba819fef999ec2024c86067e8'),
    'visual-search/hotel-bf1a15d5215e89e8797fd49c3cbc2a47-768.webp': (48870, '766e706a0061cf4143ba15895f8fc8af503f5c506596f77921d00b0ce39a96da'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-64.webp': (1318, '7f9b29a2c1c2965291007a080fb1acb0f620820c0a98bb2e1deb538b8915758e'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-128.webp': (4064, '82429257af5268354a9d1706514f22ba61f58a7a6871cfdc51dca6f6e9fa0881'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-384.webp': (20684, 'efb7c243be788a808f4151225111096e0ed030e3e0de00a576ea21f6735ce9f7'),
    'visual-search/hotel-dcefcbbdcc2dc484b2c3260eddaf08cc-768.webp': (64032, '0dde7bcd21bcdf2a4f8172337e0dcc3dfd3a22988f7abf3660bb98e9b3532e5b'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-64.webp': (956, '68da999000c0330df83581ae33ecad20feac040c5d6a7d51ea943412d0f95c75'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-128.webp': (2604, '50c9c3c79554694826efeb50dae8f2c50c26d05eb9c4507f0369dc3ee2fc1f3e'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-384.webp': (12808, '21f7c692510e608b2c270b47b2cb9fd11695b61996c6638e028724a097c27138'),
    'visual-search/hotel-e14d47a4ff2e582a9cce96dd496405d8-768.webp': (37922, '767ef3aee646b9b51cf4bc8395d74d5dbb6794664a0d44070ff82a12b54db0ed'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-64.webp': (1344, '032c854910eec6536c9b250e61f787c49fe3c3f0603134818f2cc04778c82047'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-128.webp': (4314, 'df9b33f50da3cdac7fa86ba9901dad187694ac7333aafb13dbe473d2b11f5560'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-384.webp': (26376, '528944a140cafdfaf838c62e7af893271b6c28b88b5502ed6ee4eda057e0d7ea'),
    'visual-search/hotel-e1f542de78a293d28a38273882715194-768.webp': (95066, '93601dc045cd934604d993ff03cc7bf9283a97f48adccb2ebecc2f4884e6da0a'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-64.webp': (1208, '401fd102fb62915e7c7be447ace3d6253c09eef95768a1c8474d802a1d693657'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-128.webp': (3364, '5eba5d33e45c4a9685eda11841cfa81f5193115899183dee544f531bced41637'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-384.webp': (18126, '6110fb94889f24ca065a72daa2b0db1b127c9c8b3f439548d4bb7472be1a4217'),
    'visual-search/hotel-ed191b2dff0fca0129a0488b02698090-768.webp': (31494, 'd289aef86803b8ccb6dfeeda878229f25d06b3f7e2d959008fb4fbff0b28e476'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-64.webp': (708, '4525e5ed5a817f4763332ae5ec56634a8d7771c63d95b7b8d9a91f1bca6fc2d0'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-128.webp': (1902, 'fff635b454af2e8c5dc08fe91fabb3861c44e96d3022439ac72381c8b6ca4e28'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-384.webp': (9562, '13b3259c7f094a0372bd1266e856f2d8fd89d514f035a93676ab1c721e20589c'),
    'visual-search/hotel-f55b13c928903df9645352060809ff92-768.webp': (31194, '6970fac7a25549d597af87bc1214f8b6070d42b8f40d53b3eda6b45083d22de2'),
    'visual-search/hotel-covers-d901e14b9bf5.json': (38161, 'd901e14b9bf5dcf42602e313297a985233bfbe2066b46192f2d2cd19db639296'),
    'visual-search/assets/inter-first-ru-v1.woff2': (10236, 'b745f7abe7a09c067b8592d5f2d8b6cd560be60de6b74cdfb9a6da52f645445e'),
    'visual-search/home-form-v1.css': (59075, 'df3a8e14a4ccb1f53194de23a6b4e62bb38cae2c52d450fa1262b9eb0f3291be'),
    'visual-search/public-bootstrap-v1.js': (11759, '76584f9bb5176baa63ea1fdbccdc265be1c704bae6a384abf731b8ad69fa4ddf'),
    'visual-search/entry-bootstrap-v1.js': (8985, 'b86165c813b9386e270fdb6aa2d90c9432b53f989179fd1bfc15644f564a2a62'),
    'visual-search/app.js': (383663, 'c47c87efc5d7a74e0f49837a7b130be7ebca6fdc83ec1d3ad93649935026c45f'),
    'visual-search/public-contact-v1.js': (551, 'a293983d67b0a61835e0a4df2dae93d4253524cae2ac7523c9f5a6653751a685'),
    'visual-search/home-data-v1.js': (24076, 'afb772cceaa10075e6cab783ac2d5d559d6a7b33fd9cb70ac35e9c4abbd3bc71'),
    'visual-search/home-form-v1.js': (86874, '9fdc861f2477a080e3b4153820c4bb0558773eb7e704e25a0a05410016e71b42'),
    'visual-search/public-app-v1.js': (274157, '8fbdf970657d3aa7a648ddc23c59d82c55e5e31656aa7a37deeec4db173f08f6'),
    'visual-search/entry-app-v1.js': (131345, '0bdfb71b2444b6a9ca7d725c847776355b3f53ad400af02fff4464a3ced3f1e8'),
    'visual-search/result-styles-v2.js': (83892, '6281976e2e500935fbef7ebd2debc6c3ed1b4bbac61177e2817d83764ce7729a'),
    'visual-search/entry-styles-v1.css': (70984, '968a1d3580116cb288ebc2a2af9c1230e19b0369593cc6a817a3b3357e3fc67f'),
    'visual-search/entry-v1.php': (67730, '9a002a441c23f7b07e3d794a0d725f56a25e43fbe0ba21932c6dbfbcf6b80772'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def ui_history():
    current = predecessor
    releases = []
    for expected in (5807, 5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5765, 5763, 5760, 5755, 5686):
        need(current.__name__ == f'search3_public_ui_{expected}', 'ui_history')
        releases.append(current)
        current = current.predecessor
    return tuple(releases)


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = ui_history()
    need(BASE == predecessor.RELEASE == 'f22c99f1a7227c304bf98403b6c19fb8ecdbc3a7'
         and CONTROL_PARENT == '4a7f04f5d5e7c021877458f0ba26d7b0763327b3' and PREDECESSOR_RUN == 53081339420
         and PREDECESSOR_CONTROL == '4a7f04f5d5e7c021877458f0ba26d7b0763327b3'
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE not in (p.SOURCE, p.RELEASE) and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and PREDECESSOR_RUN not in (FAILED_RUN, BUILD, BROWSER)
         and all(PREDECESSOR_RUN != p.PREDECESSOR_RUN for p in earlier)
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == NEW + ('visual-search/home-form-v1.css', 'visual-search/public-bootstrap-v1.js', 'visual-search/entry-bootstrap-v1.js', 'visual-search/app.js', 'visual-search/public-contact-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/public-app-v1.js', 'visual-search/entry-app-v1.js', 'visual-search/result-styles-v2.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php')
         and len(BEFORE) == 213 and len(NEW) == 106
         and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
         and set(NEW).isdisjoint({*predecessor.BEFORE, *predecessor.AFTER, *predecessor.GUARDS})
         and LIVE == predecessor.LIVE and set(LIVE).issubset(BEFORE)
         and (set(LIVE) - set(AFTER)).issubset(GUARDS)
         and all(row['state'] == ('absent' if k in NEW else 'present') for k, row in BEFORE.items())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and tuple(EXPECTED) == tuple(AFTER) and set(AFTER) <= set(BEFORE)
         and all(name in GUARDS for name in (
            '_preview/search3-anex-candidate/api-anex-search3-preview.php',
            '_preview/search3-anex-candidate/app/integrations/anex-additional-prices-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-initial-week-gate.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-runtime.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-evidence.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-store.php',
            '_preview/search3-anex-candidate/app/integrations/search3-messenger-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-interactive-client.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-passive-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-retained-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-preview-gateway.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-selected-tour-handoff.php',
            '_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-destination-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-hotel-stay-catalog-v2.php',
            '_preview/search3-local-candidate/data/anytour-offer-scope-index-v1.php',
            '_preview/search3-local-candidate/data/anytour-offer-store-read-v2.php',
            '_preview/search3-local-candidate/data/anytour-provider-identity-bridge-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-meal-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-scope-v1.php',
            '_preview/search3-local-candidate/data/anytour-stay-catalog-v1.php',
            '_preview/search3-local-candidate/data/db-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-read-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-v1.php',
            '_preview/search3-local-candidate/data/hotel-presentation-read-v1.php',
            '_preview/search3-local-candidate/data/price-calendar-core-v1.php',
            '_preview/search3-local-candidate/data/search3-destination-read-v1.php',
            '_preview/search3-local-candidate/data/search3-local-results-read-v1.php',
            '_preview/search3-next-candidate/data/db-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-v1.php',
            '_preview/search3-next-candidate/prototype-search/config.js',
            '_preview/search3-next-candidate/visual-search/index.php',
            'analytics-config.php',
            'analytics-v4.js',
            'api-v2.php',
            'data/anytour-search-meal-catalog-v1.php',
            'data/db-v1.php',
            'data/departures-v1.php',
            'data/hotel-search-v1.php',
            'data/search3-meal-catalog-read-v1.php',
            'home-entry-v1.php',
            'home-hero-v1-1100.avif',
            'home-hero-v1-680.avif',
            'home-hero-v1-680.jpg',
            'home-hero-v1.jpg',
            'home-v1.css',
            'home-v1.php',
            'index.php',
            'lead-form-guard-v1.js',
            'lead-search-context.js',
            'poisk-turov/index.php',
            'prototype-search/calendar-exact-hotel-v1.js',
            'prototype-search/data.js',
            'prototype-search/hotel-popularity-v1.js',
            'prototype-search/lead.js',
            'prototype-search/messenger-context-v1.js',
            'prototype-search/messenger-flow-v1.js',
            'prototype-search/search-lifecycle-v1.js',
            'prototype-search/source-receipt-v1.js',
            'runtime-v3.js',
            'search-page-v2.php',
            'search3-canonical-profiles-v1.js',
            'search3-local-db-provider-v1.js',
            'seo-config.php',
            'site-footer-v1.php',
            'site-header-v2.css',
            'site-header-v2.php',
            'tour-controller-v4.js',
            'visual-search/assets/inter-form-v1.woff2',
            'visual-search/assets/inter-home-ru-v1.woff2',
            'visual-search/assets/inter-home-v1.woff2',
            'visual-search/filter-panel-v1.js',
            'visual-search/flight-picker-ui-v1.js',
            'visual-search/flight-picker-v18.js',
            'visual-search/home-mobile-v1.css',
            'visual-search/hotel-0016389a50c143f118d49222c06d810e-128.webp',
            'visual-search/hotel-0016389a50c143f118d49222c06d810e-64.webp',
            'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-128.webp',
            'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-64.webp',
            'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-128.webp',
            'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-64.webp',
            'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-128.webp',
            'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-64.webp',
            'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-128.webp',
            'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-64.webp',
            'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-128.webp',
            'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-64.webp',
            'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-128.webp',
            'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-64.webp',
            'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-128.webp',
            'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-64.webp',
            'visual-search/hotel-558cc788138dcbba2e955a683e41e467-128.webp',
            'visual-search/hotel-558cc788138dcbba2e955a683e41e467-64.webp',
            'visual-search/hotel-5a66da544babde4f584175f461e168f3-128.webp',
            'visual-search/hotel-5a66da544babde4f584175f461e168f3-64.webp',
            'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-128.webp',
            'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-64.webp',
            'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-128.webp',
            'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-64.webp',
            'visual-search/hotel-68723f1418315542906709998a017015-128.webp',
            'visual-search/hotel-68723f1418315542906709998a017015-64.webp',
            'visual-search/hotel-76df281832df741e577fad938262c50d-128.webp',
            'visual-search/hotel-76df281832df741e577fad938262c50d-64.webp',
            'visual-search/hotel-94593567d173a1f208eb522233dea6c9-128.webp',
            'visual-search/hotel-94593567d173a1f208eb522233dea6c9-64.webp',
            'visual-search/hotel-97a7a57e2e237353ec23c39436485098-128.webp',
            'visual-search/hotel-97a7a57e2e237353ec23c39436485098-64.webp',
            'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-128.webp',
            'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-64.webp',
            'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-128.webp',
            'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-64.webp',
            'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-128.webp',
            'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-64.webp',
            'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-128.webp',
            'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-64.webp',
            'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-128.webp',
            'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-64.webp',
            'visual-search/hotel-details-v1.js',
            'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-128.webp',
            'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-64.webp',
            'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-128.webp',
            'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-64.webp',
            'visual-search/hotel-suggestions-v1.json',
            'visual-search/hotel-suggestions-v1.php',
            'visual-search/index.html',
            'visual-search/initial-form-v1.css',
            'visual-search/lead-runtime-v1.js',
            'visual-search/live-bridge.js',
            'visual-search/mobile-controls-v1.css',
            'visual-search/offer-list-v1.js',
            'visual-search/public-analytics-v1.js',
            'visual-search/public-build.json',
            'visual-search/public-calendar-receipt-v1.js',
            'visual-search/public-config-v1.js',
            'visual-search/public-data-v1.js',
            'visual-search/public-profiles-v1.js',
            'visual-search/public-url-v1.js',
            'visual-search/result-styles-v1.js',
            'visual-search/result-view-v1.js',
            'visual-search/result-view-v2.js',
            'visual-search/result-view-v3.js',
            'visual-search/result-view-v5.js',
            'visual-search/styles.css',
            'visual-search/tour-view-v1.js',
            'visual-search/tour-view-v2.js',
            'visual-search/tour-view-v3.js',
            'visual-search/tour-view-v4.js',
        ))
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == '0644'
                 and (k in NEW or BEFORE[k]['mode'] == '0644')
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES and AFTER[k]['sha256'] != BEFORE[k].get('sha256')
                 for k in AFTER)
         and all((AFTER[k]['size'], AFTER[k]['sha256']) == EXPECTED[k] for k in AFTER)
         and all(type(pin['size']) is int and re.fullmatch('[0-9a-f]{64}', pin['sha256'])
                 for pin in AFTER.values())
         and GUARDS == tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER))), 'distinct_assets')
    need(APPLY_COMMAND != '/update-search3-ui-5767' and UNDO_COMMAND != '/rollback-search3-ui-5767'
         and OFFER != 'public-search3-ui-5767-v1' and INVERSE != 'public-search3-ui-5767-v1-rollback'
         and all(APPLY_COMMAND != p.APPLY_COMMAND and UNDO_COMMAND != p.UNDO_COMMAND
                 and OFFER != p.OFFER and INVERSE != p.INVERSE for p in earlier), 'distinct_operation')


def check_predecessor():
    # Keep the native journal and receipt checks, including the immutable
    # run, owner, job, operation, ordered write set and restore proof.
    result = predecessor.original_install(PREDECESSOR_RUN)
    need(result.get('control_source') == PREDECESSOR_CONTROL and result.get('command_comment_id') == 8271955743
         and result.get('snapshot_sha256') == 'f1d95940d258728339c9d1f451e4516427a4edaf8acbd0d18d6bc27229cdc120'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and 'kept' not in result and result.get('changed') == list(predecessor.AFTER)
         and 'media' not in result
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18378286190')
    need(meta.get('id') == 18378286190 and meta.get('digest') == 'sha256:0c7f04ec08b5e6c59aaf1694bb7509b4d4617374ecc4b1c7bce629b12652641c'
         and meta.get('name') == f'search3-public-ui-5807-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 1337
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == PREDECESSOR_CONTROL, 'predecessor_artifact')
    job = api('/actions/jobs/164371557159')
    need(job.get('id') == 164371557159 and job.get('run_id') == PREDECESSOR_RUN
         and job.get('run_attempt') == 1 and job.get('name') == predecessor.JOB
         and job.get('head_sha') == PREDECESSOR_CONTROL and job.get('status') == 'completed'
         and job.get('conclusion') == 'success', 'predecessor_job')


def check_stopped_attempt():
    # Pin the exact retained receipt reviewed offline. It proves refusal before
    # executing the remote script, not whether a host-key probe took place.
    command = f'/update-search3-ui-5767 {FAILED_CONTROL} public-search3-ui-5767-v1'
    comment = api(f'/issues/comments/{FAILED_COMMENT}')
    need(comment.get('id') == FAILED_COMMENT
         and comment.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}'
         and comment.get('created_at') == '2026-12-29T23:23:57Z', 'stopped_comment')
    previous.owner(comment, command)
    previous.check_journal({'command_comment_id': FAILED_COMMENT}, command)
    run = api(f'/actions/runs/{FAILED_RUN}')
    need(run.get('id') == FAILED_RUN and run.get('path') == root.WORKFLOW
         and run.get('head_sha') == FAILED_CONTROL and run.get('head_branch') == 'main'
         and run.get('event') == 'issue_comment' and run.get('run_attempt') == 1
         and run.get('status') == 'completed' and run.get('conclusion') == 'failure'
         and run.get('actor', {}).get('id') == run.get('triggering_actor', {}).get('id') == 226193297,
         'stopped_run')
    job = api(f'/actions/jobs/{FAILED_JOB}')
    need(job.get('id') == FAILED_JOB and job.get('run_id') == FAILED_RUN and job.get('run_attempt') == 1
         and job.get('head_sha') == FAILED_CONTROL and job.get('name') == 'search3-ui-5767-public-install'
         and job.get('status') == 'completed' and job.get('conclusion') == 'failure', 'stopped_job')
    meta = api(f'/actions/artifacts/{FAILED_RECEIPT}')
    need(meta.get('id') == FAILED_RECEIPT and meta.get('name') == f'search3-public-ui-5767-{FAILED_RUN}-1'
         and meta.get('digest') == 'sha256:' + FAILED_ZIP and meta.get('size_in_bytes') == 388
         and meta.get('expired') is False and meta.get('workflow_run', {}).get('id') == FAILED_RUN
         and meta.get('workflow_run', {}).get('head_sha') == FAILED_CONTROL, 'stopped_receipt')


def identity(event, env):
    control = env.get('GITHUB_SHA', '')
    comment = event.get('comment', {})
    command = comment.get('body', '')
    original = None
    if command != f'{APPLY_COMMAND} {control} {OFFER}':
        match = re.fullmatch(re.escape(UNDO_COMMAND + ' ' + control + ' ')
                             + r'([1-9][0-9]{0,19}) ' + re.escape(INVERSE), command)
        need(match is not None, 'command')
        original = int(match[1])
    previous.owner(comment, command)
    synthetic = {**event, 'comment': {**comment, 'body': f'{AGE_RECOVERY_PREFIX} {control} {AGE_RECOVERY_OPERATION}'}}
    _, comment_id = readiness_event(synthetic, env, age_recovery=True)
    run = int(env['GITHUB_RUN_ID'])
    history = {PREDECESSOR_RUN, FAILED_RUN, *(p.PREDECESSOR_RUN for p in ui_history())}
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # Delegate pre-5771 checks to the last installer without a pinned merge parent.
    earlier = ui_history()
    base = next(p for p in earlier if p.__name__ == 'search3_public_ui_5765')
    base.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    required = ('search3-ui-5767-public-contracts',
                *(p.CONTRACT_JOB for p in earlier[:earlier.index(base)]), CONTRACT_JOB)
    for name in required:
        rows = [c for c in checks if c.get('name') == name and c.get('head_sha') == reviewed]
        need(rows and root.green(max(rows, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    check_distinct_release()
    pr = api('/pulls/5811')
    need(pr.get('number') == 5811
         and pr.get('head', {}).get('sha') == SOURCE and pr.get('head', {}).get('repo', {}).get('full_name') == root.REPO
         and pr.get('base', {}).get('ref') == 'release/search3-production-ready-v1'
         and pr.get('merged') is True and pr.get('merge_commit_sha') == RELEASE, 'candidate_pr')
    source = api('/git/commits/' + SOURCE)
    need(source.get('tree', {}).get('sha') == TREE, 'candidate_tree')
    release = api('/git/commits/' + RELEASE)
    need(release['tree']['sha'] == TREE and [p['sha'] for p in release['parents']] == [BASE, SOURCE]
         and api('/git/ref/heads/release/search3-production-ready-v1')['object']['sha'] == RELEASE,
         'release_moved')
    for run_id, workflow in ((BUILD, 'build-search3-whole-site-preview'), (BROWSER, 'search3-visual-migration')):
        run = api('/actions/runs/' + str(run_id))
        need(run.get('id') == run_id and run.get('event') == 'pull_request'
             and run.get('path') == f'.github/workflows/{workflow}.yml'
             and run.get('head_sha') == SOURCE and run.get('run_attempt') == 1
             and run.get('status') == 'completed' and run.get('conclusion') == 'success', 'candidate_checks')
    artifacts = root.pages(f'/actions/runs/{BUILD}/artifacts', 'artifacts')
    matching = [a for a in artifacts if a.get('id') == ARTIFACT]
    need(len(matching) == 1 and matching[0].get('expired') is False
         and matching[0].get('digest') == 'sha256:' + ARCHIVE
         and matching[0].get('name') == f'search3-site-preview-{SOURCE}-{BUILD}-1', 'candidate_artifact')
    raw = root.download(ARTIFACT, ARCHIVE)
    need(len(raw) == matching[0]['size_in_bytes'], 'candidate_archive')
    return checked_payload(raw)


def original_install(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'original_control')
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5811-{run_id}-1')
    evidence = previous.evidence_from(artifact)
    result = evidence.get('remote', {})
    need(evidence.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('source') == SOURCE and result.get('run_id') == run_id
         and result.get('control_source') == control and result.get('changed') == list(AFTER) and 'kept' not in result
         and result.get('restored') == [] and 'media' not in result
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('snapshot_verified') is result.get('restore_drill_verified') is True, 'original_receipt')
    command = api('/issues/comments/' + str(result['command_comment_id']))
    previous.owner(command, f'{APPLY_COMMAND} {control} {OFFER}')
    need(command.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}',
         'original_journal')
    return result


def checked_payload(raw):
    """Read pinned regular files in memory. Never unpack or execute the preview site."""
    need(root.sha(raw) == ARCHIVE, 'archive_digest')
    with root.zip_files(raw) as archive:
        name = 'search3-whole-site-preview.tar.gz'
        need(archive.namelist().count(name) == 1, 'candidate_archive')
        content = archive.read(name)
    need(root.sha(content) == TAR_SHA256, 'tar_digest')
    # Some LIVE variants are built alongside the isolated review graph.
    # No review fallback or remapping of arbitrary archive paths is allowed.
    # All projected LIVE files must be present in the artifact. Verify unchanged
    # projections against installed pins without rewriting them on the host.
    required = set(AFTER) | set(LIVE)
    wanted = {('payload/visual-search/live-artifacts/' if k in LIVE else 'payload/') + k: k for k in required}
    need(len(wanted) == len(required), 'candidate_order')
    checked = set()
    payload = {}
    with tarfile.open(fileobj=io.BytesIO(content), mode='r:gz') as package:
        for member in package:
            need(member.name not in ('payload/visual-search/result-styles-v1.js', 'payload/visual-search/result-view-v1.js', 'payload/visual-search/result-view-v2.js', 'payload/visual-search/result-view-v3.js', 'payload/visual-search/result-view-v4.js', 'payload/visual-search/tour-view-v1.js', 'payload/visual-search/tour-view-v2.js', 'payload/visual-search/tour-view-v3.js'), 'legacy_view_payload')
            if member.isfile() and member.name.startswith('payload/visual-search/live-artifacts/'):
                need(member.name in wanted, 'unreviewed_live_asset')
            path = wanted.get(member.name)
            if path is None:
                continue
            pin = AFTER[path] if path in AFTER else BEFORE[path]
            need(path not in checked and member.isfile() and member.mode == 0o644
                 and 0 < member.size == pin['size'] <= root.MAX_BYTES, 'candidate_member')
            data = package.extractfile(member).read()
            need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
            checked.add(path)
            if path in AFTER:
                payload[path] = base64.b64encode(data).decode('ascii')
    need(checked == required and payload.keys() == AFTER.keys(), 'candidate_missing')
    return payload


def remote_program(ident, candidate, accepted):
    pins = {
        'IDENT': ident, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + file_operations + REMOTE + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5811'
    work.mkdir(mode=0o700)
    key, known = work / 'key', work / 'known'
    evidence = {'status': 'blocked_no_replay', 'ssh_requested': False}
    complete = False
    try:
        event = root._tv_json(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
        ident, original, command = identity(event, os.environ)
        evidence.update(ident, predecessor_run=PREDECESSOR_RUN, source_artifact=ARTIFACT, next_release=RELEASE)
        control = ident['control_source']
        check_main(control)
        previous.check_journal(ident, command)
        check_distinct_release()
        check_stopped_attempt()
        if original:
            accepted = original_install(original)
            payload = remote_program(ident, {}, accepted)
        else:
            check_reviewed_control(control)
            candidate = check_candidate()
            check_predecessor()
            payload = remote_program(ident, candidate, None)

        host, user = os.environ['PREVIEW_HOST'], os.environ['PREVIEW_USER']
        need(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}', host)
             and re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'ssh_identity')
        raw = os.environ['PREVIEW_KEY'].replace('\r', '')
        need(0 < len(raw) <= 32768, 'ssh_key')
        if not raw.startswith('-----BEGIN '):
            raw = base64.b64decode(raw, validate=True).decode()
        with key.open('x') as out:
            out.write(raw.rstrip() + '\n')
        key.chmod(0o600)
        scan = root.carrier.run(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host])
        need(0 < len(scan) <= 8192, 'host_key')
        known.write_bytes(scan)
        known.chmod(0o600)
        options = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                   '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                   '-o', 'ConnectTimeout=15']
        previous.check_journal(ident, command)
        check_main(control)
        evidence.update(status='unknown_no_replay', ssh_requested=True)
        root.home_finish_checkpoint(work, evidence)
        output = root.carrier.run(['ssh', *options, user+'@'+host, 'python3 -I -S -B -'],
                                  input=payload.encode(), timeout=180)
        need(len(output) < 16384, 'remote_receipt_size')
        result = root._tv_json(output)
        expected = 'restored_verified' if original else 'installed_verified'
        need(all(result.get(k) == v for k, v in ident.items()) and result.get('source') == SOURCE
             and result.get('operation') == (INVERSE if original else OFFER), 'remote_receipt_identity')
        evidence.update(status=result['status'], remote=result)
        complete = (result['status'] == expected and 'media' not in result
                    and 'kept' not in result and result.get('changed') == (list(reversed(AFTER)) if original else list(AFTER))
                    and result.get('restored') == [] and result.get('snapshot_verified') is True
                    and result.get('restore_drill_verified') is True
                    and result.get('supplier_calls') == result.get('real_leads') == 0)
    except (RuntimeError, KeyError, ValueError, OSError, subprocess.SubprocessError, tarfile.TarError, zipfile.BadZipFile) as error:
        evidence['error_type'] = type(error).__name__
        if isinstance(error, RuntimeError) and re.fullmatch(r'[a-z0-9_]{1,80}', str(error)):
            evidence['error_code'] = str(error)
    finally:
        key.unlink(missing_ok=True)
        known.unlink(missing_ok=True)
        root.home_finish_checkpoint(work, evidence)
    need(complete, 'operation_not_verified_no_replay')


if __name__ == '__main__':
    run()
