// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;
import "../src/StrategyVault.sol";

interface Broadcast {
    function envAddress(string calldata) external returns (address);
    function envUint(string calldata) external returns (uint256);
    function startBroadcast() external;
    function stopBroadcast() external;
}

// With an operator keystore configured in Foundry. The TypeScript deploy command
// additionally checks the mirror catalog and live reserves before deployment.
contract DeployVault {
    Broadcast constant vm = Broadcast(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (StrategyVault vault) {
        require(block.chainid == 296, "Hedera testnet only");
        address admin = vm.envAddress("OPERATOR_ADDRESS");
        address trader = vm.envAddress("EXECUTOR_ADDRESS");
        address treasury = vm.envAddress("TREASURY_ADDRESS");
        address stopper = vm.envAddress("GUARDIAN_ADDRESS");
        uint256 aLimit = vm.envUint("CAP_A");
        uint256 bLimit = vm.envUint("CAP_B");
        vm.startBroadcast();
        vault = new StrategyVault(
            admin,
            trader,
            treasury,
            stopper,
            IToken(address(uint160(15058))),
            IToken(address(uint160(1183558))),
            IRouter(address(uint160(19264))),
            aLimit,
            bLimit
        );
        vm.stopBroadcast();
    }
}
