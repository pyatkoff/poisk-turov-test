"""Offline admission, ordered publication and recovery for the Search3 UI."""

import base64
from copy import deepcopy
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
import zipfile
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_ui_5811 as release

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
PATHS = set(EXPECTED)
OLD_VIEWS = ('visual-search/result-styles-v1.js', 'visual-search/result-view-v1.js', 'visual-search/result-view-v2.js', 'visual-search/result-view-v3.js', 'visual-search/result-view-v4.js', 'visual-search/tour-view-v1.js', 'visual-search/tour-view-v2.js', 'visual-search/tour-view-v3.js')
OLD_VIEWS = set(OLD_VIEWS)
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
MEAL_GUARDS = ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php')
RETAINED_VIEWS = set(MEAL_GUARDS) | (OLD_VIEWS - {'visual-search/result-view-v4.js'}) | {
    'visual-search/result-view-v5.js',
    'visual-search/tour-view-v4.js',
    'visual-search/hotel-suggestions-v1.php',
    'visual-search/hotel-suggestions-v1.json',
    'search3-local-db-provider-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/public-profiles-v1.js',
}
CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-28T00:00:00Z'
COMMAND = f'/update-search3-ui-5811 {CONTROL} public-search3-ui-5811-v1'
ROLLBACK = f'/rollback-search3-ui-5811 {CONTROL} 999 public-search3-ui-5811-v1-rollback'
EVENT = {
    'repository': {'full_name': release.root.REPO}, 'action': 'created',
    'issue': {'number': 1646},
    'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                'user': {'id': 226193297}, 'author_association': 'OWNER'},
}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


def pin(data):
    return {'state': 'present', 'mode': '0644', 'size': len(data), 'sha256': release.root.sha(data)}


def encoded(files):
    return {path: base64.b64encode(data).decode('ascii') for path, data in files.items()}


class Admission(unittest.TestCase):
    def test_exact_commands_source_and_write_set(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        event = deepcopy(EVENT)
        event['comment']['body'] = ROLLBACK
        self.assertEqual(release.identity(event, ENV), (IDENT, 999, ROLLBACK))
        self.assertEqual(release.SOURCE, '5ceb6aa7dd7fc07d203152115db3f9fc64a9b5cf')
        self.assertEqual(release.TREE, '797491a36eb5fb4d84ee7b605a444b7ce97d8199')
        self.assertEqual(release.RELEASE, '532df7bacf195605918091ceb9509f8399ee6d8d')
        self.assertEqual(release.BASE, 'f22c99f1a7227c304bf98403b6c19fb8ecdbc3a7')
        self.assertEqual(release.BUILD, 53131265337)
        self.assertEqual(release.BROWSER, 53131265234)
        self.assertEqual(release.ARTIFACT, 18399005582)
        self.assertEqual(release.ARCHIVE, '96a3ff0a179bb3024fd9707d76bf2287ef080aafa2f2a17e397a37b17229b086')
        self.assertEqual(release.TAR_SHA256, 'e4085250ee2ac1bcfd435641509dba811f3965493c4f4c17a397e189345969a1')
        self.assertEqual(release.PREDECESSOR_RUN, 53081339420)
        self.assertEqual(release.PREDECESSOR_CONTROL, '4a7f04f5d5e7c021877458f0ba26d7b0763327b3')
        self.assertEqual(release.CONTROL_PARENT, '4a7f04f5d5e7c021877458f0ba26d7b0763327b3')
        prior = release.predecessor
        self.assertEqual(prior.__name__, 'search3_public_ui_5807')
        self.assertEqual(release.BASE, prior.RELEASE)
        release.check_distinct_release()
        self.assertEqual(release.NEW, NEW)
        self.assertEqual(release.LIVE, LIVE)
        self.assertEqual(len(release.BEFORE), 213)
        self.assertEqual(release.BEFORE, {**prior.BEFORE, **prior.AFTER, **{k: {'state': 'absent'} for k in NEW}})
        self.assertTrue(set(NEW).isdisjoint(prior.GUARDS))
        self.assertTrue(set(NEW).isdisjoint({*prior.BEFORE, *prior.AFTER}))
        self.assertEqual(tuple(k for k in release.AFTER if k.endswith('.webp')), NEW[:104])
        self.assertEqual(tuple(release.AFTER)[104], 'visual-search/hotel-covers-d901e14b9bf5.json')
        self.assertTrue(set(MEAL_GUARDS).issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.isdisjoint(release.AFTER))
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        self.assertEqual(tuple(EXPECTED), NEW + ('visual-search/home-form-v1.css', 'visual-search/public-bootstrap-v1.js', 'visual-search/entry-bootstrap-v1.js', 'visual-search/app.js', 'visual-search/public-contact-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/public-app-v1.js', 'visual-search/entry-app-v1.js', 'visual-search/result-styles-v2.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php'))
        for name, (size, sha) in EXPECTED.items():
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            self.assertEqual(release.BEFORE[name]['state'], 'absent' if name in NEW else 'present')
            self.assertNotEqual(release.BEFORE[name].get('sha256'), sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_closed_scope_and_last_switch(self):
        self.assertEqual(tuple(release.AFTER)[-1], 'visual-search/entry-v1.php')
        self.assertEqual(release.EXPECTED, EXPECTED)
        self.assertTrue(PATHS.issubset(release.BEFORE))
        for name in release.AFTER:
            for field, value in (('size', 1), ('sha256', '0' * 64)):
                wrong = deepcopy(release.AFTER)
                wrong[name][field] = value
                with (self.subTest(name=name, field=field), patch.object(release, 'AFTER', wrong),
                      self.assertRaisesRegex(RuntimeError, 'distinct_assets')):
                    release.check_distinct_release()
        for bad in (dict(reversed(list(release.AFTER.items()))), dict(list(release.AFTER.items())[:-1]),
                    {**release.AFTER, 'poisk-turov/index.php': release.BEFORE['poisk-turov/index.php']},
                    {**release.AFTER, 'visual-search/entry-styles-v1.css': release.BEFORE['visual-search/entry-styles-v1.css']}):
            with patch.object(release, 'AFTER', bad), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
                release.check_distinct_release()
        for name in (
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
        ):
            self.assertIn(name, release.GUARDS)
        for name in ('_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
                     'data/hotel-search-v1.php', 'visual-search/public-analytics-v1.js'):
            self.assertIn(name, release.GUARDS)
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            for previous in release.ui_history():
                with (self.subTest(key=key, previous=previous.__name__),
                      patch.object(release, key, getattr(previous, key)), self.assertRaises(RuntimeError)):
                    release.check_distinct_release()

    def test_review_requires_entire_control_chain(self):
        tree = {'parents': [{'sha': release.CONTROL_PARENT}, {'sha': CONTROL}]}
        required = tuple(f'search3-ui-{n}-public-contracts' for n in (5767, 5807, 5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5811))
        base = release.ui_history()[15]
        self.assertEqual(base.__name__, 'search3_public_ui_5765')
        with (patch.object(base, 'check_reviewed_control'), patch.object(release, 'api', return_value={
                'parents': [{'sha': '0' * 40}, {'sha': CONTROL}]}), self.assertRaisesRegex(RuntimeError, 'control_base')):
            release.check_reviewed_control(CONTROL)
        for omit in (*required, None):
            checks = [{'id': i, 'name': name, 'head_sha': CONTROL, 'status': 'completed', 'conclusion': 'success',
                       'app': {'slug': 'github-actions'}}
                      for i, name in enumerate(required) if name != omit]
            with (self.subTest(omit=omit), patch.object(release, 'api', return_value=tree),
                  patch.object(release.root, 'pages', return_value=checks),
                  patch.object(base, 'check_reviewed_control') as chain):
                if omit:
                    with self.assertRaises(RuntimeError):
                        release.check_reviewed_control(CONTROL)
                else:
                    release.check_reviewed_control(CONTROL)
                chain.assert_called_once_with(CONTROL)

    def test_reject_older_commands_wrong_owner_and_replay(self):
        old = [value for prior in release.ui_history() for value in (
            f'{prior.APPLY_COMMAND} {CONTROL} {prior.OFFER}',
            f'{prior.UNDO_COMMAND} {CONTROL} 999 {prior.INVERSE}',
            ROLLBACK.replace('999', str(prior.PREDECESSOR_RUN)))]
        for wrong in (COMMAND + ' visual-search/app.js', COMMAND + '\n',
                      COMMAND.replace(CONTROL, 'a' * 40), *old,
                      f'/update-search3-ui-5767 {CONTROL} public-search3-ui-5767-v1',
                      f'/rollback-search3-ui-5767 {CONTROL} 999 public-search3-ui-5767-v1-rollback',
                      ROLLBACK.replace('999', str(release.FAILED_RUN)),
                      ROLLBACK.replace('999', str(release.PREDECESSOR_RUN)),
                      ROLLBACK.replace('999', ENV['GITHUB_RUN_ID']), ROLLBACK + ' x'):
            event = deepcopy(EVENT)
            event['comment']['body'] = wrong
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5811}),
                                    ('comment', 'user', {'id': 1}), ('comment', 'author_association', 'MEMBER'),
                                    ('comment', 'updated_at', 'edited')]:
            event = deepcopy(EVENT)
            event[section][key] = wrong
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for key, wrong in [('GITHUB_RUN_ATTEMPT', '2'), ('GITHUB_REF', 'refs/heads/unreviewed'),
                           ('GITHUB_TRIGGERING_ACTOR', 'other')]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(EVENT, {**ENV, key: wrong})

    def test_reject_unmerged_or_replaced_candidate(self):
        pr = {
            'number': 5811, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5811')

    def test_receipt_requires_complete_ordered_install_and_owner(self):
        record = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': list(EXPECTED),
                  'restored': [], 'real_leads': 0, 'supplier_calls': 0,
                  'snapshot_verified': True, 'restore_drill_verified': True}
        command = {**EVENT['comment'], 'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646'}
        for wrong in ({'changed': list(EXPECTED)[:-1]}, {'kept': []}, {'snapshot_verified': False},
                      {'restore_drill_verified': False}, {'source': release.predecessor.SOURCE},
                      {'operation': release.predecessor.OFFER}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[
                    {'head_sha': CONTROL}, command]) as api,
                  patch.object(release.previous, 'native_receipt', return_value='fixture') as meta,
                  patch.object(release.previous, 'evidence_from', return_value={
                      'status': 'installed_verified', 'remote': {**record, **wrong}})):
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'original_receipt'):
                        release.original_install(IDENT['run_id'])
                    api.assert_called_once_with('/actions/runs/1000')
                else:
                    self.assertEqual(release.original_install(IDENT['run_id']), record)
                    self.assertEqual(api.call_args_list, [call('/actions/runs/1000'), call('/issues/comments/100')])
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5811-1000-1')

    def test_artifact_accepts_only_the_checked_files(self):
        files = {name: ('sample ' + name).encode() for name in release.AFTER}
        policy = {name: pin(data) for name, data in files.items()}
        retained = {k: ('kept ' + k).encode() for k in LIVE if k not in files}
        kept_pins = {k: pin(data) for k, data in retained.items()}
        archive_files = {**files, **retained}

        def check(entries, wrong_pin=None, mode=0o644):
            content = io.BytesIO()
            with tarfile.open(fileobj=content, mode='w:gz') as archive:
                for name, data in entries:
                    prefix = 'payload/visual-search/live-artifacts/' if name in LIVE else 'payload/'
                    entry = tarfile.TarInfo(prefix + name)
                    entry.mode, entry.size = mode, len(data)
                    archive.addfile(entry, io.BytesIO(data))
            container = io.BytesIO()
            with zipfile.ZipFile(container, 'w') as archive:
                archive.writestr('search3-whole-site-preview.tar.gz', content.getvalue())
            raw = container.getvalue()
            pins = dict(AFTER=policy, BEFORE={**release.BEFORE, **kept_pins},
                        TAR_SHA256=release.root.sha(content.getvalue()),
                        ARCHIVE=release.root.sha(raw))
            if wrong_pin:
                pins[wrong_pin] = '0' * 64
            with patch.multiple(release, **pins):
                return release.checked_payload(raw)

        entries = list(archive_files.items())
        self.assertEqual(check(entries + [('analytics-v4.js', b'not selected'),
                                          ('visual-search/public-build.json', b'preview only')]), encoded(files))
        for name in archive_files:
            with self.subTest(changed=name), self.assertRaisesRegex(RuntimeError, 'candidate_payload'):
                check({**archive_files, name: b'X' + archive_files[name][1:]}.items())
        for name in OLD_VIEWS:
            with self.subTest(legacy=name), self.assertRaisesRegex(RuntimeError, 'legacy_view_payload'):
                check(entries + [(name, b'not part of this package')])
        with self.assertRaisesRegex(RuntimeError, 'unreviewed_live_asset'):
            check(entries + [('visual-search/live-artifacts/unapproved.js', b'not approved')])
        missing = [e for e in entries if e[0] != LIVE[0]]
        with self.assertRaisesRegex(RuntimeError, 'candidate_missing'):
            check(missing)
        for retained_name in retained:
            with self.assertRaisesRegex(RuntimeError, 'candidate_missing'):
                check([e for e in entries if e[0] != retained_name])
            with self.assertRaisesRegex(RuntimeError, 'candidate_member'):
                check(entries + [(retained_name, retained[retained_name])])
        for wrong_mode in (0o600, 0o755):
            with self.subTest(mode=wrong_mode), self.assertRaisesRegex(RuntimeError, 'candidate_member'):
                check(entries, mode=wrong_mode)
        for wrong in (entries[:-1], entries + [entries[0]]):
            with self.subTest(count=len(wrong)), self.assertRaises(RuntimeError):
                check(wrong)
        for key in ('ARCHIVE', 'TAR_SHA256'):
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check(entries, key)

    def test_refused_command_and_payload_stay_consumed(self):
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            with (self.subTest(key=key), patch.object(release, key, getattr(release, 'FAILED_TAR' if key == 'TAR_SHA256' else 'FAILED_' + key)),
                  self.assertRaises(RuntimeError)):
                release.check_distinct_release()
        with patch.object(release, 'RELEASE', release.UI_BASE), self.assertRaises(RuntimeError):
            release.check_distinct_release()
        config = deepcopy(release.AFTER)
        config['visual-search/entry-styles-v1.css'] = release.BEFORE['visual-search/entry-styles-v1.css']
        with patch.object(release, 'AFTER', config), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
            release.check_distinct_release()
        event = deepcopy(EVENT)
        event['comment']['id'] = release.FAILED_COMMENT
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ID': str(release.FAILED_RUN)})

    def test_pinned_predecessor(self):
        record = {'control_source': release.PREDECESSOR_CONTROL, 'command_comment_id': 8271955743,
                  'snapshot_sha256': 'f1d95940d258728339c9d1f451e4516427a4edaf8acbd0d18d6bc27229cdc120',
                  'supplier_calls': 0, 'real_leads': 0, 'restored': [], 'changed': list(release.predecessor.AFTER)}
        artifact = {'id': 18378286190, 'name': 'search3-public-ui-5807-53081339420-1',
                    'digest': 'sha256:0c7f04ec08b5e6c59aaf1694bb7509b4d4617374ecc4b1c7bce629b12652641c', 'size_in_bytes': 1337,
                    'expired': False, 'workflow_run': {'id': 53081339420, 'head_sha': release.PREDECESSOR_CONTROL}}
        job = {'id': 164371557159, 'run_id': 53081339420, 'run_attempt': 1,
               'name': release.predecessor.JOB, 'head_sha': release.PREDECESSOR_CONTROL,
               'status': 'completed', 'conclusion': 'success'}
        for wrong in ({'digest': 'sha256:' + '0'*64}, {'id': 1}, {'expired': True}, {'workflow_run': {}}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[{**artifact, **wrong}, job]) as api,
                  patch.object(release.predecessor, 'original_install', return_value=record) as checked):
                calls = [call('/actions/artifacts/18378286190')]
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'predecessor_artifact'):
                        release.check_predecessor()
                else:
                    release.check_predecessor()
                    calls.append(call('/actions/jobs/164371557159'))
                checked.assert_called_once_with(53081339420)
                self.assertEqual(api.call_args_list, calls)
        for key in job:
            with (self.subTest(key=key), patch.object(release, 'api', side_effect=[artifact, {**job, key: None}]),
                  patch.object(release.predecessor, 'original_install', return_value=record),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_job')):
                release.check_predecessor()
        for wrong in ({'control_source': CONTROL}, {'snapshot_sha256': '0'*64}, {'real_leads': 1},
                      {'supplier_calls': 1}, {'command_comment_id': 1}, {'restored': ['other']}, {'media': {}},
                      {'kept': list(MEAL_GUARDS)}, {'kept': []}, {'changed': []}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api') as api,
                  patch.object(release.predecessor, 'original_install', return_value={**record, **wrong}),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_receipt')):
                release.check_predecessor()
            api.assert_not_called()

    def test_exact_frozen_failure_proof(self):
        self.assertEqual(release.FAILED_RECEIPT, 18194055930)
        self.assertEqual(release.FAILED_JOB, 162886674923)
        self.assertEqual(release.FAILED_RUN, 52636268499)
        self.assertEqual(release.FAILED_COMMENT, 8203256314)
        self.assertEqual(release.FAILED_CONTROL, 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567')
        self.assertEqual(release.FAILED_ZIP, '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed')
        text = f'/update-search3-ui-5767 {release.FAILED_CONTROL} public-search3-ui-5767-v1'
        old = '2026-12-29T23:23:57Z'
        owner = {'id': 226193297}
        comment = {'id': release.FAILED_COMMENT, 'body': text, 'author_association': 'OWNER', 'user': owner,
                   'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646',
                   'created_at': old, 'updated_at': old}
        common = {'status': 'completed', 'conclusion': 'failure', 'run_attempt': 1, 'head_sha': release.FAILED_CONTROL}
        run = {**common, 'id': release.FAILED_RUN, 'head_branch': 'main', 'event': 'issue_comment',
               'path': release.root.WORKFLOW, 'actor': owner, 'triggering_actor': owner}
        job = {**common, 'id': release.FAILED_JOB, 'run_id': release.FAILED_RUN,
               'name': 'search3-ui-5767-public-install'}
        meta = {'id': release.FAILED_RECEIPT, 'workflow_run': run, 'size_in_bytes': 388, 'expired': False,
                'name': 'search3-public-ui-5767-52636268499-1', 'digest': 'sha256:' + release.FAILED_ZIP}
        for index, wrong in ((0, {'updated_at': 'edited'}), (1, {'run_attempt': 2}), (1, {'conclusion': 'success'}),
                             (2, {'run_id': 1}), (3, {'expired': True}), (3, {'digest': 'sha256:' + 'a'*64}),
                             (3, {'size_in_bytes': 389}), (3, {})):
            rows = [comment, run, job, meta]
            rows[index] = {**rows[index], **wrong}
            with (self.subTest(index=index, wrong=wrong), patch.object(release, 'api', side_effect=rows),
                  patch.object(release.previous, 'check_journal', autospec=True) as journal):
                if wrong:
                    with self.assertRaises(RuntimeError):
                        release.check_stopped_attempt()
                else:
                    release.check_stopped_attempt()
                    journal.assert_called_once_with({'command_comment_id': release.FAILED_COMMENT}, text)

    def test_refusal_proof_failure_stops_before_transport(self):
        with tempfile.TemporaryDirectory() as work:
            event = Path(work) / 'event.json'
            event.write_text(json.dumps(EVENT), encoding='utf-8')
            env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event)}
            with (patch.dict(os.environ, env), patch.object(release, 'check_main', autospec=True),
                  patch.object(release.previous, 'check_journal', autospec=True),
                  patch.object(release, 'check_stopped_attempt', side_effect=RuntimeError('stopped_receipt')) as stopped,
                  patch.object(release.root.carrier, 'run') as transport,
                  patch.object(release, 'check_candidate') as candidate, self.assertRaises(RuntimeError)):
                release.run()
            stopped.assert_called_once_with()
            transport.assert_not_called()
            candidate.assert_not_called()

    def test_no_media_reinstallation(self):
        self.assertFalse(hasattr(release, 'media_archive'))
        self.assertFalse(hasattr(release, 'MEDIA_REMOTE'))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, None))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, {}))

    def test_runner_requires_full_receipt(self):
        examples = [list(release.AFTER), list(release.AFTER)[:-1]]
        if len(release.AFTER) > 1:
            examples.append(list(reversed(release.AFTER)))
        for changed in examples:
            with self.subTest(changed=len(changed)), tempfile.TemporaryDirectory() as work:
                event = Path(work) / 'event.json'
                event.write_text(json.dumps(EVENT), encoding='utf-8')
                env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event),
                       'PREVIEW_HOST': 'fixture.invalid', 'PREVIEW_USER': 'fixture',
                       'PREVIEW_KEY': '-----BEGIN FIXTURE-----'}
                result = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                          'status': 'installed_verified', 'changed': changed, 'restored': [],
                          'snapshot_verified': True, 'restore_drill_verified': True,
                          'supplier_calls': 0, 'real_leads': 0}
                responses = [b'fixture-host-key', json.dumps(result).encode()]
                with (patch.dict(os.environ, env),
                      patch.object(release, 'check_main', autospec=True) as main,
                      patch.object(release.previous, 'check_journal', autospec=True) as journal,
                      patch.object(release, 'check_stopped_attempt', autospec=True) as stopped,
                      patch.object(release, 'check_reviewed_control', autospec=True) as control,
                      patch.object(release, 'check_candidate', return_value=encoded(
                          {name: b'fixture' for name in release.AFTER})) as candidate,
                      patch.object(release, 'check_predecessor', autospec=True) as predecessor,
                      patch.object(release.root.carrier, 'run', side_effect=responses) as transport):
                    if changed == list(EXPECTED):
                        release.run()
                    else:
                        with self.assertRaises(RuntimeError):
                            release.run()
                self.assertEqual(main.call_args_list, [call(CONTROL), call(CONTROL)])
                self.assertEqual(journal.call_args_list, [call(IDENT, COMMAND), call(IDENT, COMMAND)])
                stopped.assert_called_once_with()
                control.assert_called_once_with(CONTROL)
                candidate.assert_called_once_with()
                predecessor.assert_called_once_with()
                self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
                folder = Path(work) / 'search3-public-ui-5811'
                self.assertFalse((folder / 'key').exists())
                self.assertFalse((folder / 'known').exists())
                receipt = json.loads((folder / 'evidence.json').read_text(encoding='utf-8'))
                self.assertEqual(receipt['remote'], result)


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.public = home / 'public'
        self.backup = home / 'private'
        self.backup.mkdir(mode=0o700)
        (self.public / 'visual-search/assets').mkdir(parents=True)
        self.guard = 'analytics-v4.js'
        self.php = 'poisk-turov/index.php'
        self.old = {name: ('old ' + name).encode() for name in release.AFTER if name not in NEW}
        self.old.update({name: ('retained ' + name).encode() for name in RETAINED_VIEWS})
        self.old[self.guard] = b'unchanged analytics'
        self.old[self.php] = b'unchanged PHP'
        self.new = {name: ('updated ' + name).encode() for name in release.AFTER}
        for name, data in self.old.items():
            file = self.public / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(0o644)
        self.inodes = {name: (self.public / name).stat().st_ino for name in self.old}
        baseline = {name: pin(data) for name, data in self.old.items()}
        baseline.update({k: {'state': 'absent'} for k in NEW})
        policy = patch.multiple(release, BEFORE=baseline, AFTER={name: pin(data) for name, data in self.new.items()},
                                GUARDS=tuple(sorted(RETAINED_VIEWS | {self.guard, self.php})))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail_at=None, observe=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else encoded(self.new)
        scope = {}
        program, sep, _ = release.remote_program(ident, payload, accepted).rpartition('\nhome = ')
        self.assertTrue(sep)
        exec(compile(program, '<public-ui-transaction>', 'exec'), scope)
        if observe is not None:
            exchange = scope['checked_pair']

            def record(*args):
                exchange(*args)
                if args[2].startswith('drill/'):
                    return
                observe.append((args[2], tuple((self.public / path).read_bytes()
                                              if (self.public / path).exists() else None for path in EXPECTED)))

            scope['checked_pair'] = record
        if fail_at:
            checked_pair = scope['checked_pair']

            def fail_once(*args):
                checked_pair(*args)
                if args[2] == fail_at:
                    scope['checked_pair'] = checked_pair
                    raise OSError('simulated failure after intermediate exchange')

            scope['checked_pair'] = fail_once
        result = scope['transaction'](str(self.public), str(self.backup))
        # Include both path journals and large identifiers in interruption tests.
        receipt = {**result, 'run_id': 10**20 - 1, 'command_comment_id': 10**20 - 1}
        self.assertLess(len((json.dumps(receipt, sort_keys=True) + '\n').encode()), 16384)
        return result

    def assert_original(self):
        for name in NEW:
            self.assertFalse(os.path.lexists(self.public / name))
        for name, data in self.old.items():
            file = self.public / name
            self.assertEqual(file.read_bytes(), data)
            self.assertEqual(file.stat().st_ino, self.inodes[name])
            self.assertEqual(file.stat().st_mode & 0o777, 0o644)

    def test_install_snapshot_drill_and_exact_rollback(self):
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        self.assertTrue(result['snapshot_verified'] and result['restore_drill_verified'])
        self.assertEqual(result['changed'], list(self.new))
        private = self.backup / release.OFFER
        self.assertEqual(release.root.sha((private / 'snapshot/manifest.json').read_bytes()), result['snapshot_sha256'])
        for index, (name, data) in enumerate(self.new.items()):
            self.assertEqual((self.public / name).read_bytes(), data)
            for copy in ('snapshot', 'drill'):
                if name in NEW:
                    self.assertFalse(os.path.lexists(private / copy / str(index)))
                else:
                    self.assertEqual((private / copy / str(index)).read_bytes(), self.old[name])
        for name in RETAINED_VIEWS | {self.guard, self.php}:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assertNotIn('kept', result)
        self.assertNotIn('kept', undone)
        self.assert_original()

    def test_predecessor_and_guard_drift_refuse_before_write(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'new owner update')
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(list(self.backup.iterdir()))
                self.assertEqual(current.read_bytes(), b'new owner update')
                current.write_bytes(self.old[name])
                self.assert_original()

    def test_missing_installed_asset_never_created(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                parked = self.public / 'parked'
                current.rename(parked)
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(os.path.lexists(current))
                self.assertFalse(list(self.backup.iterdir()))
                parked.rename(current)
                self.assert_original()

    def test_meal_catalog_drift_blocks_inverse_before_reservation(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        for name in MEAL_GUARDS:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'owner update')
                result = self.execute(installed)
                self.assertEqual(result['status'], 'blocked_no_replay')
                self.assertEqual(result['changed'], [])
                self.assertFalse((self.backup / release.INVERSE).exists())
                self.assertEqual(current.read_bytes(), b'owner update')
                self.assertEqual(current.stat().st_ino, self.inodes[name])
                self.assertTrue(all((self.public / k).read_bytes() == v for k, v in self.new.items()))
                current.write_bytes(self.old[name])
        self.assertEqual(self.execute(installed)['status'], 'restored_verified')
        self.assert_original()

    def test_rollback_rejects_replaced_inode(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        name = list(self.new)[0]
        foreign = self.public / name
        clone = self.public / 'replacement'
        clone.write_bytes(self.new[name])
        clone.chmod(0o644)
        inode = clone.stat().st_ino
        clone.replace(foreign)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        self.assertEqual(foreign.stat().st_ino, inode)
        for key, data in self.new.items():
            self.assertEqual((self.public / key).read_bytes(), data)

    def test_inverse_interrupted_after_reverse_exchange_restores_installed_graph(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        changed = list(reversed(self.new))
        self.assertEqual(changed[0], 'visual-search/entry-v1.php')
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
        for name in RETAINED_VIEWS:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])

    def test_exchange_order_in_both_directions(self):
        order = list(EXPECTED)
        events = []
        installed = self.execute(observe=events)
        self.assertEqual(installed['status'], 'installed_verified')
        old, new = self.old, self.new
        self.assertEqual(events, [
            (path, tuple(new[key] if j <= i else old.get(key) for j, key in enumerate(order)))
            for i, path in enumerate(order)])
        events.clear()
        restored = self.execute(installed, observe=events)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assertEqual(events, [
            (order[i], tuple(new[key] if j < i else old.get(key) for j, key in enumerate(order)))
            for i in reversed(range(len(order)))])
        self.assert_original()

    def _interruption(self, index):
        changed = list(self.new)[:index+1]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()

    def _inverse_interruption(self, index):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        changed = list(reversed(self.new))[:index+1]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])

    def test_new_path_cannot_replace_an_existing_file(self):
        for name in NEW:
            path = self.public / name
            with self.subTest(path=name):
                path.write_bytes(b'owner file')
                inode = path.stat().st_ino
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertEqual(path.stat().st_ino, inode)
                self.assertEqual(path.read_bytes(), b'owner file')
                self.assertFalse(list(self.backup.iterdir()))
                path.unlink()
                self.assert_original()

    def test_partial_install_preserves_the_original_set(self):
        changed = list(self.new)[:max(1, len(self.new) // 2)]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_failed_install_restores_the_original_set(self):
        changed = list(self.new)
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_rollback_rejects_an_intervening_edit(self):
        installed = self.execute()
        path = list(self.new)[len(self.new) // 2]
        (self.public / path).write_bytes(b'new owner update')
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), b'new owner update' if name == path else data)

    def test_failed_inverse_restores_installed_set(self):
        installed = self.execute()
        order = list(reversed(self.new))
        changed = order[:max(1, len(order) // 2)]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        outcome = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(outcome['status'], 'automatically_restored_no_replay')
        self.assertEqual(outcome['changed'], changed)
        self.assertEqual(outcome['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
            self.assertEqual(current.stat().st_mode & 0o777, 0o644)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')


# Each interruption needs its own fresh operation directory and inode set.
for index in range(len(EXPECTED)):
    setattr(Transaction, f'test_install_after_exchange_{index + 1}', lambda self, i=index: self._interruption(i))
    setattr(Transaction, f'test_restore_after_exchange_{index + 1}', lambda self, i=index: self._inverse_interruption(i))


if __name__ == '__main__':
    unittest.main()
